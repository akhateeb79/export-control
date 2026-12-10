'use strict';
import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertOctagon, CheckCircle2, Clock, FileText, ShieldAlert, ArrowLeft,
  Download, Fingerprint, Lock, ChevronRight, ChevronDown, AlertTriangle,
  RefreshCw, Upload, X, UserCheck, ArrowRight, Cpu
} from 'lucide-react';
import { apiFetch, apiFetchRaw } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';
import { getSession } from '../lib/auth';
import DocumentUpload from '../components/DocumentUpload';
import RedFlagPanel from '../components/RedFlagPanel';
import CatchAllPanel from '../components/CatchAllPanel';
import CaseEvaluation from '../components/CaseEvaluation';
import RecommendedActionsPanel from '../components/RecommendedActionsPanel';
import StatusBadge from '../components/StatusBadge';

/* ─── helpers ──────────────────────────────────────────── */
function fmt(v) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function timeAgo(v) {
  if (!v) return '';
  const m = Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 60000));
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
function riskTone(score) {
  const n = Number(score || 0);
  if (n >= 75) return { color: '#F87171', label: 'HIGH' };
  if (n >= 40) return { color: '#FBBF24', label: 'MEDIUM' };
  return { color: '#34D399', label: 'LOW' };
}

/* ─── data hook (unchanged logic) ─────────────────────── */
function useCaseDetail(id) {
  const [payload, setPayload]   = useState(null);
  const [error, setError]       = useState('');
  const [actionState, setAction]= useState({ busy: '', error: '' });
  const [rationale, setRationale]    = useState('');
  const [reviewerName, setReviewerName] = useState(getSession()?.user?.display_name || getSession()?.user?.email || '');
  const [reviewNotes, setReviewNotes]   = useState('');
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [actions, setActions]   = useState([]);
  const [cecoUserId, setCecoUserId] = useState(null);
  const [pdfBusy, setPdfBusy]   = useState(false);
  const [toast, setToast]       = useState('');
  const [live, setLive]         = useState(false);
  const prevStateRef = useRef(null);

  const load = useCallback(async () => {
    try { setPayload(await apiFetch(`/api/v1/cases/${id}`)); setError(''); }
    catch (e) { setError(e.message); }
  }, [id]);

  const loadActions = useCallback(async () => {
    try { const r = await apiFetch(`/api/v1/cases/${id}/recommended-actions`); setActions(r.actions || []); }
    catch { setActions([]); }
  }, [id]);

  useEffect(() => { load(); loadActions(); }, [load, loadActions]);

  useEffect(() => {
    if (getSession()?.user?.role !== 'COMPLIANCE_ADMIN') return;
    let active = true;
    apiFetch('/api/v1/icp/programme').then(r => { if (active) setCecoUserId(r.programme?.ceco_user_id || null); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const state = payload?.case?.state;
  const terminal = !state || ['APPROVED','BLOCKED','CLOSED','FAILED'].includes(state);
  const isHumanGate = ['SCREENING_REVIEW','PENDING_DECISION','AWAITING_CECO_REVIEW','REVIEW_REQUIRED'].includes(state);

  // Live updates: subscribe to the case monitor SSE stream so the current step,
  // state and next action update in real time while the pipeline runs — no page
  // refresh needed. Falls back to polling below if the stream drops.
  useEffect(() => {
    if (terminal || isHumanGate) { setLive(false); return; }
    let cancelled = false, source, timer, delay = 1000;
    const EVENTS = ['agent_started','agent_completed','agent_failed','agent_retrying','state_changed','case_blocked','recommendation_ready','actions_generated','ceco_gate_triggered','stream_closed'];
    function connect() {
      if (cancelled) return;
      try { source = new EventSource(`/api/v1/cases/${id}/monitor/stream?client_id=${encodeURIComponent(`cd-${id}-${Date.now()}`)}`); }
      catch { return; }
      source.onopen = () => { if (!cancelled) { setLive(true); delay = 1000; } };
      const recv = (msg) => {
        if (cancelled) return;
        if (msg?.type === 'actions_generated') loadActions();
        else load();
      };
      EVENTS.forEach(n => source.addEventListener(n, recv));
      source.onerror = () => {
        source.close(); setLive(false);
        if (cancelled) return;
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      };
    }
    connect();
    return () => { cancelled = true; clearTimeout(timer); source?.close(); setLive(false); };
  }, [id, terminal, isHumanGate, load, loadActions]);

  // Polling fallback — covers human-gate states (no SSE agent activity) and any
  // dropped stream, so the page still advances on its own.
  useEffect(() => {
    if (terminal) return;
    const t = setInterval(load, isHumanGate ? 4000 : 3000);
    return () => clearInterval(t);
  }, [id, terminal, isHumanGate, load]);

  // Announce every state change so the user sees the new step/next action
  // immediately instead of inferring it from the panel.
  useEffect(() => {
    if (!state) return;
    const prev = prevStateRef.current;
    prevStateRef.current = state;
    if (prev && prev !== state) {
      const n = nextActionFor(state, 'en');
      setToast(`Now ${state.replace(/_/g, ' ')} — ${n.action}`);
      setTimeout(() => setToast(''), 6000);
    }
  }, [state]);

  async function runAction(action, path, opts) {
    setAction({ busy: action, error: '' });
    try { await apiFetch(path, opts); await load(); setAction({ busy: '', error: '' }); }
    catch (e) { setAction({ busy: '', error: errorMessage(e) }); }
  }

  // Submit an amendment from the in-app dialog. Reflects the change instantly by
  // reloading the case; throws so the dialog can show inline errors.
  async function amendCase(fields) {
    const reason = String(fields?.reason || '').trim();
    if (!reason) throw new Error('An amendment reason is required.');
    const body = { reason };
    const dest = String(fields?.destination_country || '').trim();
    const endUse = String(fields?.declared_end_use || '').trim();
    if (dest) body.destination_country = dest.toUpperCase();
    if (endUse) body.stated_end_use = endUse;
    setAction({ busy: 'amend', error: '' });
    try {
      await apiFetch(`/api/v1/cases/${id}/amend`, { method: 'PATCH', body: JSON.stringify(body) });
      await load();
      setAction({ busy: '', error: '' });
    } catch (e) {
      setAction({ busy: '', error: errorMessage(e) });
      throw e;
    }
  }

  // Resume a pipeline that stalled at SCREENING/SUBMITTED (e.g. the worker was
  // interrupted by a redeploy). Re-drives orchestration from where it left off.
  async function retrigger() {
    setAction({ busy: 'resume', error: '' });
    try {
      await apiFetch(`/api/v1/cases/${id}/retrigger`, { method: 'POST', body: '{}' });
      showToast('Processing resumed — the pipeline is running again.');
      await load();
      setAction({ busy: '', error: '' });
    } catch (e) { setAction({ busy: '', error: errorMessage(e) }); }
  }

  async function cloneCase() {
    try { const r = await apiFetch(`/api/v1/cases/${id}/clone`, { method: 'POST', body: '{}' }); window.location.assign(`/cases/${r.case.id}`); }
    catch (e) { setAction({ busy: '', error: errorMessage(e) }); }
  }

  async function downloadPdf() {
    setPdfBusy(true);
    try {
      const r = await apiFetchRaw(`/api/v1/reports/shipment-summary/${id}`);
      if (!r.ok) throw new Error(errorMessage({ status: r.status }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = `shipment-summary-${payload?.case?.case_ref}.pdf`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) { setAction(p => ({ ...p, error: e.message })); }
    finally { setPdfBusy(false); }
  }

  function showToast(msg) { setToast(msg); setTimeout(() => setToast(''), 5000); }

  return {
    payload, error, load, loadActions, actions,
    actionState, setAction,
    rationale, setRationale,
    reviewerName, setReviewerName,
    reviewNotes, setReviewNotes,
    reviewConfirmed, setReviewConfirmed,
    cecoUserId, pdfBusy,
    toast, showToast, live,
    runAction, amendCase, cloneCase, downloadPdf, retrigger,
  };
}

/* ─── agent config ─────────────────────────────────────── */
function buildAgentConfig(payload, lang) {
  const c = payload?.case || {};
  const screening = payload?.screening_results || [];
  const classifications = Array.isArray(payload?.classifications)
    ? payload.classifications
    : payload?.classifications?.results || [];
  const assessments = payload?.licence?.assessments || [];
  // The licence payload nests the determination (id + outcome live here, not at
  // the top level of `licence`).
  const licenceDet = payload?.licence?.determination || null;
  const licenceOutcome = licenceDet?.outcome || licenceDet?.result_outcome || null;
  const rec = c.unified_recommendation;
  const eval_ = payload?.evaluation;

  const hasScreening = screening.length > 0;
  const hasClass     = classifications.length > 0;
  // A potential hit an officer has cleared as a false positive is no longer
  // "review required"; a confirmed real hit (or confirmed-hit decision) blocks.
  const isConfirmedHit = s => s.status === 'CONFIRMED_HIT' || s.review_decision === 'SANCTIONS_HIT_CONFIRMED';
  const isClearedHit   = s => s.review_decision === 'FALSE_POSITIVE_CONFIRMED';
  const isOpenHit      = s => s.status === 'POTENTIAL_HIT' && !isClearedHit(s);
  const confirmedHits  = screening.filter(isConfirmedHit).length;
  const openHits       = screening.filter(isOpenHit).length;
  const clearedHits    = screening.filter(isClearedHit).length;
  const hasAssess    = assessments.length >= 1;
  const hasEndUse    = assessments.length >= 2;
  // Red flags come from the officer-entered case_red_flag_assessments row,
  // surfaced by the detail endpoint as `red_flag_assessment`.
  const redFlagAssessment = payload?.red_flag_assessment || null;
  const redFlags = redFlagAssessment?.flags_identified || eval_?.red_flags || [];
  const hasRedFlag   = Boolean(redFlagAssessment || eval_?.red_flags?.length);
  const hasCatchAll  = Boolean(c.catch_all_assessment);
  const hasLicence   = Boolean(licenceDet?.id);
  const hasRec       = Boolean(rec);

  const stateFor = (has) => has ? 'completed' : (c.state === 'DRAFT' ? 'waiting' : 'running');
  const isAr = lang === 'ar';

  return [
    {
      id: 1,
      name: isAr ? 'استخراج المستندات' : 'Document Extraction & Manifest Parser',
      short: isAr ? 'المستندات' : 'Documents',
      status: payload?.documents?.length > 0 || c.document_count > 0 ? 'completed' : 'waiting',
      confidence: payload?.documents?.length > 0 ? 98 : null,
      summary: isAr ? `${payload?.documents?.length || c.document_count || 0} مستند(ات)` : `${payload?.documents?.length || c.document_count || 0} document(s) parsed`,
      findings: [
        `Destination: ${c.destination_country || '—'}`,
        `End use: ${c.declared_end_use || c.stated_end_use || '—'}`,
        `Incoterms: ${c.incoterms || '—'}`,
        `Ship date: ${fmt(c.planned_ship_date)}`,
      ],
    },
    {
      id: 2,
      name: isAr ? 'فحص العقوبات والأشخاص المرفوضين' : 'Sanctions & Denied Persons Screening',
      short: isAr ? 'العقوبات' : 'Sanctions',
      gate: c.state === 'SCREENING_REVIEW' ? 'active' : 'gate',
      gateRole: 'COMPLIANCE_OFFICER',
      status: stateFor(hasScreening),
      confidence: hasScreening ? (confirmedHits ? 100 : openHits ? 72 : 99) : null,
      summary: hasScreening
        ? (confirmedHits ? `CONFIRMED HIT — ${confirmedHits} match(es)`
          : openHits ? `${openHits} potential hit(s) — review required`
          : clearedHits ? `${clearedHits} potential hit(s) reviewed & cleared (false positive)`
          : `All ${screening.length} record(s) CLEAR`)
        : (isAr ? 'بانتظار الفحص' : 'Screening pending'),
      tone: confirmedHits ? 'blocked' : openHits ? 'warning' : hasScreening ? 'ok' : undefined,
      findings: hasScreening ? screening.slice(0, 5).map(s => `${s.party_name || s.screened_name || 'Party'}: ${s.status} (score ${s.match_score ?? '—'})`) : ['No results yet'],
    },
    {
      id: 3,
      name: isAr ? 'تصنيف المنتجات (ECCN/HS)' : 'Product Classification (ECCN/HS/NCL)',
      short: isAr ? 'التصنيف' : 'Classification',
      status: stateFor(hasClass),
      confidence: hasClass ? (classifications[0]?.confidence_score ? Math.round(classifications[0].confidence_score * 100) : 91) : null,
      summary: hasClass
        ? `${classifications.length} product(s) · ${classifications.filter(cl => cl.eccn_code && cl.eccn_code !== 'EAR99').length} require licence check`
        : (isAr ? 'بانتظار التصنيف' : 'Classification pending'),
      findings: hasClass
        ? classifications.slice(0, 5).map(cl => `${cl.product_name || cl.part_number || 'Product'}: ECCN ${cl.eccn_code || '—'} · HS ${cl.hs_code || '—'}`)
        : ['No results yet'],
    },
    {
      id: 4,
      name: isAr ? 'تقييم العناية الواجبة للمستخدم النهائي' : 'End-User Due Diligence Assessment',
      short: isAr ? 'المستخدم النهائي' : 'End-User DD',
      status: stateFor(hasAssess),
      confidence: hasAssess ? (assessments[0]?.risk_level === 'HIGH' ? 78 : 94) : null,
      summary: hasAssess ? `Risk: ${assessments[0]?.risk_level || '—'}` : (isAr ? 'بانتظار التقييم' : 'Assessment pending'),
      findings: hasAssess ? [assessments[0]?.reasoning?.slice(0, 220) || 'No detail'] : ['No results yet'],
    },
    {
      id: 5,
      name: isAr ? 'تقييم الاستخدام النهائي والانتشار' : 'End-Use & Proliferation Risk Assessment',
      short: isAr ? 'الاستخدام النهائي' : 'End-Use Risk',
      status: stateFor(hasEndUse),
      confidence: hasEndUse ? (assessments[1]?.risk_level === 'HIGH' ? 81 : 96) : null,
      summary: hasEndUse ? `Risk: ${assessments[1]?.risk_level || '—'}` : (isAr ? 'بانتظار التقييم' : 'Assessment pending'),
      findings: hasEndUse ? [assessments[1]?.reasoning?.slice(0, 220) || 'No detail'] : ['No results yet'],
    },
    {
      id: 6,
      name: isAr ? 'كشف العلامات الحمراء والتحويل' : 'Red Flag & Diversion Risk Detection',
      short: isAr ? 'العلامات الحمراء' : 'Red Flags',
      status: stateFor(hasRedFlag),
      confidence: hasRedFlag ? 89 : null,
      summary: hasRedFlag
        ? `${redFlags.length} concern(s) identified${redFlagAssessment?.investigation_completed ? ' · investigated' : ''}`
        : (isAr ? 'بانتظار التحليل' : 'Red flag analysis pending'),
      findings: redFlags.length
        ? redFlags.slice(0, 5).map(f => f.description || f.flag || (typeof f === 'string' ? f : JSON.stringify(f)))
        : ['No results yet'],
    },
    {
      id: 7,
      name: isAr ? 'فحص بند الشمول والانتشار النووي' : 'Catch-All & Proliferation Clause Screening',
      short: isAr ? 'بند الشمول' : 'Catch-All',
      status: stateFor(hasCatchAll),
      confidence: hasCatchAll ? 93 : null,
      summary: hasCatchAll ? String(c.catch_all_assessment).slice(0, 80) : (isAr ? 'بانتظار الفحص' : 'Catch-all screening pending'),
      findings: hasCatchAll ? [String(c.catch_all_assessment).slice(0, 300)] : ['No results yet'],
    },
    {
      id: 8,
      name: isAr ? 'تقييم متطلبات رخصة التصدير' : 'Export Licence Requirement Assessment',
      short: isAr ? 'الترخيص' : 'Licence',
      status: stateFor(hasLicence),
      confidence: hasLicence ? (['NLR', 'NO_LICENCE_REQUIRED'].includes(licenceOutcome) ? 97 : 85) : null,
      summary: hasLicence ? `Outcome: ${licenceOutcome || '—'}` : (isAr ? 'بانتظار التقييم' : 'Licence assessment pending'),
      findings: hasLicence
        ? [`Outcome: ${licenceOutcome || '—'}`, ...(licenceDet?.reasoning ? [licenceDet.reasoning.slice(0, 200)] : [])]
        : ['No results yet'],
    },
    {
      id: 9,
      name: isAr ? 'درجة المخاطر الموحدة والتوصية' : 'Unified Risk Score & Recommendation',
      short: isAr ? 'التوصية' : 'Recommendation',
      gate: ['PENDING_DECISION', 'AWAITING_CECO_REVIEW'].includes(c.state) ? 'active' : 'gate',
      gateRole: c.state === 'AWAITING_CECO_REVIEW' ? 'COMPLIANCE_ADMIN' : 'COMPLIANCE_OFFICER',
      status: stateFor(hasRec),
      confidence: hasRec ? (rec?.confidence_score ? Math.round(rec.confidence_score * 100) : 97) : null,
      summary: hasRec ? `${rec.risk_score}/100 · ${rec.risk_level} · ${rec.licence_outcome}` : (isAr ? 'بانتظار التوصية' : 'Recommendation pending'),
      findings: hasRec
        ? [`Risk: ${rec.risk_score}/100 · ${rec.risk_level}`, `Licence: ${rec.licence_outcome}`, rec.reasoning?.slice(0, 200) || ''].filter(Boolean)
        : ['No results yet'],
    },
  ];
}

/* ─── Stepper ──────────────────────────────────────────── */
function StepIcon({ status }) {
  if (status === 'completed') return <CheckCircle2 size={14} style={{ color: '#34D399' }} />;
  if (status === 'running')   return <Clock size={14} style={{ color: '#FBBF24' }} />;
  return <div style={{ width: 10, height: 10, borderRadius: '50%', border: '2px solid var(--cd-border-default)' }} />;
}

function Stepper({ agents, lang, live }) {
  const done = agents.filter(a => a.status === 'completed').length;
  return (
    <div style={{ padding: '14px 16px', background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
            {lang === 'ar' ? 'مسار التحقق التسلسلي' : '9-Agent Pipeline'}
          </div>
          {live && (
            <span title={lang === 'ar' ? 'تحديث مباشر' : 'Live — updating automatically'} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 9, fontWeight: 700, color: '#34D399', fontFamily: 'var(--cd-font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#34D399', boxShadow: '0 0 0 3px rgba(52,211,153,0.2)' }} />
              {lang === 'ar' ? 'مباشر' : 'Live'}
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--cd-text-secondary)' }}>
          <b style={{ color: done === 9 ? '#34D399' : 'var(--cd-text-primary)' }}>{done}</b> / 9 {lang === 'ar' ? 'مكتمل' : 'complete'}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-start' }}>
        {agents.map((a, i) => {
          const isGate = Boolean(a.gate);
          const gateActive = a.gate === 'active';
          const isLast = i === agents.length - 1;
          // A human gate gets a violet ring (amber + pulsing when it is the step
          // awaiting action right now) so the two manual steps stand out from the
          // automated agents.
          const ring = a.status === 'completed' ? 'rgba(52,211,153,0.4)'
            : gateActive ? 'rgba(251,191,36,0.9)'
            : isGate ? 'rgba(167,139,250,0.7)'
            : a.status === 'running' ? 'rgba(251,191,36,0.4)'
            : 'var(--cd-border-default)';
          const bg = a.status === 'completed' ? 'rgba(52,211,153,0.12)'
            : gateActive ? 'rgba(251,191,36,0.18)'
            : isGate ? 'rgba(167,139,250,0.12)'
            : a.status === 'running' ? 'rgba(251,191,36,0.12)'
            : 'var(--cd-bg-surface-raised)';
          const title = isGate ? `${a.name} — human gate (${a.gateRole})` : a.name;
          const nameColor = gateActive ? '#FBBF24' : isGate ? '#A78BFA' : a.status === 'completed' ? 'var(--cd-text-secondary)' : 'var(--cd-text-muted)';
          // Connector segments on each side of the node colour green once the
          // node to their left is complete.
          const leftDone  = i > 0 && agents[i - 1].status === 'completed';
          const rightDone = a.status === 'completed';
          return (
            <div key={a.id} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                <div style={{ flex: 1, height: 2, background: i === 0 ? 'transparent' : (leftDone ? 'rgba(52,211,153,0.4)' : 'var(--cd-border-default)') }} />
                <div title={title} style={{
                  position: 'relative', width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  background: bg,
                  border: `${isGate ? 2 : 1}px solid ${ring}`,
                  boxShadow: gateActive ? '0 0 0 3px rgba(251,191,36,0.18)' : 'none',
                }}>
                  {isGate && a.status !== 'completed'
                    ? <UserCheck size={14} style={{ color: gateActive ? '#FBBF24' : '#A78BFA' }} />
                    : <StepIcon status={a.status} />}
                  {isGate && (
                    <span style={{ position: 'absolute', top: -4, right: -4, width: 12, height: 12, borderRadius: '50%', background: gateActive ? '#FBBF24' : '#A78BFA', color: '#1a1a2e', fontSize: 7, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--cd-font-mono)' }}>
                      {a.gate === 'active' ? '!' : '•'}
                    </span>
                  )}
                </div>
                <div style={{ flex: 1, height: 2, background: isLast ? 'transparent' : (rightDone ? 'rgba(52,211,153,0.4)' : 'var(--cd-border-default)') }} />
              </div>
              <div style={{ marginTop: 6, fontSize: 10, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: nameColor, lineHeight: 1 }}>{a.id}</div>
              <div title={a.name} style={{ marginTop: 3, fontSize: 9, textAlign: 'center', color: nameColor, lineHeight: 1.25, maxWidth: '100%', padding: '0 2px', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                {a.short || a.name}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 10, color: 'var(--cd-text-muted)' }}>
        <UserCheck size={12} style={{ color: '#A78BFA' }} />
        <span>{lang === 'ar' ? 'خطوات تتطلب مراجعة بشرية (بوابتان)' : 'Steps requiring human review (2 gates): ② Sanctions · ⑨ Final decision / CECO'}</span>
      </div>
    </div>
  );
}

/* ─── Next-action banner (state → action → role) ───────── */
function nextActionFor(state, lang) {
  const isAr = lang === 'ar';
  const map = {
    DRAFT:                { icon: FileText,     tone: 'neutral', role: isAr ? 'المُنشئ' : 'Initiator',
      action: isAr ? 'مسودة — يرسلها المُنشئ للمعالجة.' : 'Draft — initiator submits for processing.' },
    SCREENING:            { icon: Cpu,          tone: 'auto',    role: isAr ? 'آلي' : 'Automated',
      action: isAr ? 'الفحص جارٍ — لا إجراء مطلوب.' : 'Screening in progress — automated, no action needed.' },
    SCREENING_REVIEW:     { icon: ShieldAlert,  tone: 'gate',    role: 'COMPLIANCE_OFFICER',
      action: isAr ? 'بانتظار مراجعة العقوبات — يجب على مسؤول الامتثال تصفية أو تأكيد المطابقة المحتملة.' : 'Awaiting sanctions review — COMPLIANCE_OFFICER must clear or confirm the potential hit(s).' },
    REVIEW_REQUIRED:      { icon: AlertTriangle,tone: 'gate',    role: 'COMPLIANCE_OFFICER',
      action: isAr ? 'التصنيف يحتاج مراجعة بشرية من مسؤول الامتثال.' : 'Classification needs human review — COMPLIANCE_OFFICER must review.' },
    PENDING_DECISION:     { icon: Fingerprint,  tone: 'gate',    role: 'COMPLIANCE_OFFICER',
      action: isAr ? 'بانتظار القرار النهائي — يجب على مسؤول الامتثال الموافقة أو الإيقاف.' : 'Awaiting final decision — COMPLIANCE_OFFICER must approve or block.' },
    AWAITING_CECO_REVIEW: { icon: ShieldAlert,  tone: 'ceco',    role: 'COMPLIANCE_ADMIN',
      action: isAr ? 'بانتظار توقيع CECO — يجب على مدير الامتثال التصديق (§18/19 AWG).' : 'Awaiting CECO sign-off — COMPLIANCE_ADMIN must attest (§18/19 AWG).' },
    APPROVED:             { icon: CheckCircle2, tone: 'ok',      role: '—',
      action: isAr ? 'تمت الموافقة — تم تخليص الشحنة.' : 'Approved — shipment cleared.' },
    BLOCKED:              { icon: AlertOctagon, tone: 'blocked', role: '—',
      action: isAr ? 'تم الإيقاف — الشحنة محظورة.' : 'Blocked — shipment prohibited.' },
    CLOSED:               { icon: CheckCircle2, tone: 'neutral', role: '—',
      action: isAr ? 'أُغلقت الحالة.' : 'Case closed.' },
    FAILED:               { icon: AlertOctagon, tone: 'blocked', role: '—',
      action: isAr ? 'فشل المسار — افتح حالة جديدة.' : 'Pipeline failed — open a new case.' },
  };
  return map[state] || { icon: Clock, tone: 'neutral', role: '—', action: `State: ${state}` };
}

function NextActionBanner({ state, lang }) {
  const n = nextActionFor(state, lang);
  const Icon = n.icon;
  const palette = {
    gate:    { bg: 'rgba(251,191,36,0.1)',  border: 'rgba(251,191,36,0.4)',  fg: '#FBBF24' },
    ceco:    { bg: 'var(--cd-status-ceco-bg)', border: 'var(--cd-status-ceco-border)', fg: 'var(--cd-status-ceco-text)' },
    blocked: { bg: 'var(--cd-status-blocked-bg)', border: 'var(--cd-status-blocked-border)', fg: 'var(--cd-status-blocked-text)' },
    ok:      { bg: 'rgba(52,211,153,0.1)',  border: 'rgba(52,211,153,0.4)',  fg: '#34D399' },
    auto:    { bg: 'var(--cd-bg-surface)',  border: 'var(--cd-border-default)', fg: 'var(--cd-text-secondary)' },
    neutral: { bg: 'var(--cd-bg-surface)',  border: 'var(--cd-border-default)', fg: 'var(--cd-text-secondary)' },
  }[n.tone];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', background: palette.bg, borderBottom: `1px solid ${palette.border}`, flexWrap: 'wrap' }}>
      <Icon size={16} style={{ color: palette.fg, flexShrink: 0 }} />
      <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{state}</span>
      <ArrowRight size={13} style={{ color: 'var(--cd-text-muted)', flexShrink: 0, transform: lang === 'ar' ? 'rotate(180deg)' : 'none' }} />
      <span style={{ fontSize: 13, color: 'var(--cd-text-primary)', fontWeight: 500, flex: 1, minWidth: 180 }}>{n.action}</span>
      {n.role !== '—' && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: 'var(--cd-bg-surface-raised)', border: `1px solid ${palette.border}`, fontSize: 11, fontWeight: 700, color: palette.fg, fontFamily: 'var(--cd-font-mono)', flexShrink: 0 }}>
          <UserCheck size={12} />{n.role}
        </span>
      )}
    </div>
  );
}

/* ─── Agent accordion row ──────────────────────────────── */
function AgentRow({ a, lang }) {
  const [open, setOpen] = useState(false);
  const toneColor = a.tone === 'blocked' ? '#F87171' : a.tone === 'warning' ? '#FBBF24' : a.tone === 'ok' ? '#34D399' : 'var(--cd-text-secondary)';
  const confColor = a.confidence >= 95 ? '#34D399' : a.confidence >= 80 ? '#FBBF24' : '#F87171';
  return (
    <div style={{ border: '1px solid var(--cd-border-subtle)', borderRadius: 10, background: 'var(--cd-bg-surface)', overflow: 'hidden' }}>
      <button onClick={() => setOpen(o => !o)} style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px',
        background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
      }}>
        <span style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 10, color: 'var(--cd-text-muted)', width: 16, flexShrink: 0 }}>{a.id}</span>
        <StepIcon status={a.status} />
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--cd-text-primary)', flex: 1, textAlign: 'left' }}>{a.name}</span>
        {a.confidence !== null && (
          <span style={{ fontSize: 11, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: confColor, flexShrink: 0 }}>{a.confidence}%</span>
        )}
        <span style={{ fontSize: 12, color: toneColor, fontWeight: a.tone ? 700 : 400, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>{a.summary}</span>
        {open ? <ChevronDown size={14} style={{ color: 'var(--cd-text-muted)', flexShrink: 0 }} /> : <ChevronRight size={14} style={{ color: 'var(--cd-text-muted)', flexShrink: 0 }} />}
      </button>
      {open && (
        <div style={{ padding: '4px 14px 14px 42px', display: 'flex', flexDirection: 'column', gap: 5, borderTop: '1px solid var(--cd-border-subtle)' }}>
          {a.findings.map((d, i) => (
            <div key={i} style={{ fontSize: 12, color: 'var(--cd-text-secondary)', lineHeight: 1.5 }}>• {d}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Facts panel (collapsible) ────────────────────────── */
function FactsPanel({ payload, canEdit, lang, caseId, onApplied }) {
  const [open, setOpen] = useState(false);
  const c = payload?.case || {};
  const classifications = Array.isArray(payload?.classifications)
    ? payload.classifications
    : payload?.classifications?.results || [];
  const parties = c.parties || payload?.parties || [];
  const docs = payload?.documents || [];
  // A party whose potential hit an officer cleared as a false positive should
  // render as CLEAR, not as a live watchlist match.
  const screening = payload?.screening_results || [];
  const isClearedHit = s => s.review_decision === 'FALSE_POSITIVE_CONFIRMED';

  const partyBorder = (match) => {
    if (['CONFIRMED_HIT','BLOCKED_ENTITY'].includes(match)) return { border: '1px solid var(--cd-status-blocked-border)', background: 'var(--cd-status-blocked-bg)', color: 'var(--cd-status-blocked-text)' };
    if (['POTENTIAL_HIT','WATCHLIST_HIT'].includes(match)) return { border: '1px solid var(--cd-status-pending-border)', background: 'var(--cd-status-pending-bg)', color: 'var(--cd-status-pending-text)' };
    return { border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-primary)' };
  };

  return (
    <div style={{ border: '1px solid var(--cd-border-default)', borderRadius: 12, background: 'var(--cd-bg-surface)', overflow: 'hidden' }}>
      <button onClick={() => setOpen(o => !o)} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: 'transparent', border: 'none', cursor: 'pointer' }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
          {lang === 'ar' ? 'بيانات الشحنة والأطراف' : 'Shipment Facts & Parties'}
        </span>
        {open ? <ChevronDown size={14} style={{ color: 'var(--cd-text-muted)' }} /> : <ChevronRight size={14} style={{ color: 'var(--cd-text-muted)' }} />}
      </button>
      {open && (
        <div style={{ padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 16, borderTop: '1px solid var(--cd-border-subtle)' }}>
          {/* Case facts */}
          <div style={{ paddingTop: 12 }}>
            {[
              [lang === 'ar' ? 'الوجهة' : 'Destination', c.destination_country],
              [lang === 'ar' ? 'تاريخ الشحن' : 'Ship Date', fmt(c.planned_ship_date)],
              [lang === 'ar' ? 'بنود التسليم' : 'Incoterms', c.incoterms],
              [lang === 'ar' ? 'الاستخدام النهائي' : 'End Use', c.declared_end_use || c.stated_end_use],
              [lang === 'ar' ? 'المنتج' : 'Product', c.product_description],
              [lang === 'ar' ? 'رقم القطعة' : 'Part No.', c.product_part_number],
              [lang === 'ar' ? 'الكمية' : 'Qty', c.quantity],
              [lang === 'ar' ? 'تاريخ الإنشاء' : 'Submitted', fmt(c.created_at)],
            ].map(([label, val]) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--cd-border-subtle)', gap: 8 }}>
                <span style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontWeight: 600, flexShrink: 0 }}>{label}</span>
                <span style={{ fontSize: 12, color: 'var(--cd-text-primary)', fontWeight: 500, textAlign: 'end', wordBreak: 'break-word' }}>{val || '—'}</span>
              </div>
            ))}
          </div>

          {/* Parties */}
          {parties.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
                {lang === 'ar' ? 'الأطراف' : 'Declared Parties'}
              </div>
              {parties.map((p, i) => {
                const matchStatus = p.screening_status || p.screeningMatch;
                const partyCleared = screening.some(s => (s.party_id === p.party_id || s.party_id === p.id) && isClearedHit(s));
                const effectiveStatus = partyCleared && ['POTENTIAL_HIT','WATCHLIST_HIT'].includes(matchStatus) ? 'CLEAR' : matchStatus;
                const styles = partyBorder(effectiveStatus);
                return (
                  <div key={i} style={{ ...styles, borderRadius: 8, padding: '10px 12px', marginBottom: 6, fontSize: 11 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--cd-font-mono)', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 4 }}>
                      <span>{p.role || p.party_type || 'Party'}</span>
                      <span>{['CONFIRMED_HIT','BLOCKED_ENTITY'].includes(matchStatus) ? 'DENIED ENTITY' : partyCleared && ['POTENTIAL_HIT','WATCHLIST_HIT'].includes(matchStatus) ? 'REVIEWED — CLEARED' : ['POTENTIAL_HIT','WATCHLIST_HIT'].includes(matchStatus) ? 'WATCHLIST MATCH' : 'CLEAR'}</span>
                    </div>
                    <div style={{ fontWeight: 700, color: 'var(--cd-text-primary)' }}>{p.name || p.legal_name || '—'}</div>
                    <div style={{ fontSize: 10, opacity: 0.8 }}>{p.address || p.country || ''}</div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Classifications */}
          {classifications.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
                {lang === 'ar' ? 'السلع المصنفة' : 'Controlled Items'}
              </div>
              {classifications.map((cl, i) => (
                <div key={i} style={{ borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', padding: '10px 12px', marginBottom: 6, fontSize: 11, fontFamily: 'var(--cd-font-mono)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'var(--cd-accent-primary)', marginBottom: 4 }}>
                    <span>ECCN: {cl.eccn_code || '—'}</span>
                    <span style={{ color: 'var(--cd-text-primary)' }}>{cl.uae_control_status?.replace(/_/g, ' ') || '—'}</span>
                  </div>
                  <div style={{ color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-sans)', fontSize: 11 }}>
                    {lang === 'ar' ? (cl.product_name_ar || cl.product_name) : cl.product_name}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', marginTop: 2 }}>HS: {cl.hs_code || '—'} · Part: {cl.part_number || '—'}</div>
                </div>
              ))}
            </div>
          )}

          {/* Docs */}
          {docs.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
                {lang === 'ar' ? 'المستندات' : 'Documents'}
              </div>
              {docs.map((d, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', marginBottom: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden' }}>
                    <FileText size={12} style={{ color: 'var(--cd-text-muted)', flexShrink: 0 }} />
                    <span style={{ fontSize: 11, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.original_filename || d.filename || d.name}</span>
                  </div>
                  <span style={{ fontSize: 10, color: '#34D399', flexShrink: 0 }}>✓</span>
                </div>
              ))}
            </div>
          )}

          {/* Upload */}
          {canEdit && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
                {lang === 'ar' ? 'رفع مستند' : 'Upload Document'}
              </div>
              <DocumentUpload caseId={caseId} onApplied={onApplied} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Amend dialog (replaces window.prompt) ────────────── */
function AmendDialog({ open, caseRecord, lang, busy, onSubmit, onClose }) {
  const [reason, setReason] = useState('');
  const [dest, setDest] = useState('');
  const [endUse, setEndUse] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (open) {
      setReason(''); setErr('');
      setDest(caseRecord?.destination_country || '');
      setEndUse(caseRecord?.declared_end_use || caseRecord?.stated_end_use || '');
    }
  }, [open, caseRecord]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const isAr = lang === 'ar';

  async function submit(e) {
    e.preventDefault();
    if (!reason.trim()) { setErr(isAr ? 'سبب التعديل مطلوب.' : 'An amendment reason is required.'); return; }
    try {
      await onSubmit({ reason, destination_country: dest, declared_end_use: endUse });
      onClose();
    } catch (ex) { setErr(errorMessage(ex)); }
  }

  const label = { fontSize: 11, fontWeight: 700, color: 'var(--cd-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6, display: 'block' };
  const input = { width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-primary)', fontSize: 13, boxSizing: 'border-box', fontFamily: 'var(--cd-font-sans)' };

  return (
    <div onMouseDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(5,8,16,0.72)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <form onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}
        style={{ width: '100%', maxWidth: 480, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.5)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--cd-border-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <RefreshCw size={16} style={{ color: 'var(--cd-accent-primary)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--cd-text-primary)' }}>{isAr ? 'تعديل الحالة' : 'Amend Case'}</div>
              <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{caseRecord?.case_ref}</div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'transparent', border: 'none', color: 'var(--cd-text-muted)', cursor: 'pointer', padding: 4, display: 'flex' }}><X size={18} /></button>
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--cd-text-secondary)', lineHeight: 1.6, padding: '10px 12px', borderRadius: 8, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-subtle)' }}>
            {isAr ? 'سيعيد التعديل الحالة إلى المسودة لإعادة المعالجة. ستنعكس التغييرات فوراً.' : 'Amending returns the case to Draft for reprocessing. Your changes are reflected immediately.'}
          </div>
          <div>
            <label style={label}>{isAr ? 'سبب التعديل' : 'Amendment reason'} *</label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus rows={3}
              placeholder={isAr ? 'اذكر سبب التعديل…' : 'Describe why this case is being amended…'}
              style={{ ...input, minHeight: 80, resize: 'vertical' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={label}>{isAr ? 'الوجهة' : 'Destination'}</label>
              <input value={dest} onChange={(e) => setDest(e.target.value)} maxLength={2} placeholder="AE" style={{ ...input, textTransform: 'uppercase' }} />
            </div>
            <div>
              <label style={label}>{isAr ? 'الاستخدام النهائي' : 'Declared end use'}</label>
              <input value={endUse} onChange={(e) => setEndUse(e.target.value)} placeholder={isAr ? 'اختياري' : 'Optional'} style={input} />
            </div>
          </div>
          {err && <div style={{ fontSize: 12, color: 'var(--cd-status-blocked-text)', padding: '8px 12px', borderRadius: 8, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)' }}>{err}</div>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '14px 20px', borderTop: '1px solid var(--cd-border-subtle)' }}>
          <button type="button" onClick={onClose} style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{isAr ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" disabled={busy || !reason.trim()}
            style={{ padding: '9px 18px', borderRadius: 8, border: 'none', background: reason.trim() ? 'var(--cd-accent-primary)' : 'var(--cd-bg-surface-raised)', color: reason.trim() ? '#fff' : 'var(--cd-text-muted)', fontSize: 12, fontWeight: 700, cursor: busy || !reason.trim() ? 'not-allowed' : 'pointer' }}>
            {busy ? (isAr ? 'جار الحفظ…' : 'Saving…') : (isAr ? 'حفظ التعديل' : 'Save Amendment')}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ─── Action panel (all states) ────────────────────────── */
function ActionPanel({
  payload, lang, caseId,
  actionState, rationale, setRationale,
  reviewerName, setReviewerName, reviewNotes, setReviewNotes,
  reviewConfirmed, setReviewConfirmed,
  cecoUserId, canDecide, canEdit, role,
  runAction, onAmend, cloneCase, downloadPdf, pdfBusy, retrigger,
}) {
  const c = payload?.case || {};
  const screening = payload?.screening_results || [];
  // Only hits still open (not cleared as false positive) need officer review.
  const potentialHits = screening.filter(s => s.status === 'POTENTIAL_HIT' && s.review_decision !== 'FALSE_POSITIVE_CONFIRMED');
  // The sanctions lock ("Confirmed sanctions match — no override") is reserved for a
  // genuine confirmed hit or a terminally BLOCKED case — NOT a high risk band, and NOT
  // a potential hit that an officer has cleared as a false positive.
  const confirmedHit  = screening.some(s => s.status === 'CONFIRMED_HIT' || s.review_decision === 'SANCTIONS_HIT_CONFIRMED') || c.state === 'BLOCKED';
  const awaitingCeco = c.state === 'AWAITING_CECO_REVIEW';
  const canReviewCeco = role === 'COMPLIANCE_ADMIN' && awaitingCeco && (!cecoUserId || cecoUserId === getSession()?.user?.user_id);
  const rec = c.unified_recommendation;
  const classifications = Array.isArray(payload?.classifications) ? payload.classifications : payload?.classifications?.results || [];
  const uaeControlled = classifications.some(cl => ['UAE_CONTROLLED','UAE_DECLARATION_REQUIRED'].includes(cl.uae_control_status));
  const uaeDecl = classifications.some(cl => cl.uae_control_status === 'UAE_DECLARATION_REQUIRED');
  const wormHash = payload?.audit?.worm_hash || `sha256:${c.id?.slice(0, 28) || 'e4b9a1f8872c01994bca118d092'}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      {/* UAE warning */}
      {uaeControlled && (
        <div style={{ padding: 12, borderRadius: 10, border: `1px solid ${uaeDecl ? 'rgba(185,28,28,0.5)' : 'rgba(180,83,9,0.5)'}`, background: uaeDecl ? 'rgba(69,10,10,0.4)' : 'rgba(69,26,3,0.4)', fontSize: 11, color: uaeDecl ? '#FCA5A5' : '#FCD34D', lineHeight: 1.6 }}>
          <strong style={{ display: 'block', marginBottom: 4 }}>{lang === 'ar' ? 'القائمة الوطنية الإماراتية' : 'UAE National Control List — Action Required'}</strong>
          {uaeDecl ? (lang === 'ar' ? 'يتطلب تصريح تصدير إماراتي.' : 'One or more products require a UAE export declaration or permit.') : (lang === 'ar' ? 'مدرج في القائمة الوطنية — تحقق من متطلبات الترخيص.' : 'On UAE National Control List — verify licensing requirements.')}
        </div>
      )}

      {/* Confirmed block */}
      {confirmedHit && (
        <div style={{ padding: 12, borderRadius: 10, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', fontSize: 11, color: 'var(--cd-status-blocked-text)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 4 }}><AlertOctagon size={14} />{lang === 'ar' ? 'تم الإيقاف بحكم القانون' : 'Case Action Locked'}</div>
          <p style={{ fontSize: 10, lineHeight: 1.6, margin: 0 }}>{lang === 'ar' ? 'تطابق مؤكد مع قوائم الحظر.' : 'Confirmed sanctions match — no override available.'}</p>
        </div>
      )}

      {/* CECO callout */}
      {(awaitingCeco || c.ceco_review_required) && (
        <div style={{ padding: 12, borderRadius: 10, background: 'var(--cd-status-ceco-bg)', border: '1px solid var(--cd-status-ceco-border)', fontSize: 11, color: 'var(--cd-status-ceco-text)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 4 }}><ShieldAlert size={14} />§18/19 AWG Legal Warning</div>
          <p style={{ fontSize: 10, lineHeight: 1.6, margin: 0 }}>{lang === 'ar' ? 'يستوجب توقيع CECO الشخصي قبل أي قرار.' : 'Requires CECO personal attestation under German criminal law.'}</p>
        </div>
      )}

      {/* AI recommendation */}
      {rec && (
        <div style={{ padding: 12, borderRadius: 10, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)' }}>
          <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
            {lang === 'ar' ? 'توصية AI الموحدة' : 'AI Unified Recommendation'}
          </div>
          {[
            [lang === 'ar' ? 'درجة المخاطرة' : 'Risk score', `${rec.risk_score ?? '—'}/100`],
            [lang === 'ar' ? 'مستوى الخطر' : 'Risk level', rec.risk_level || '—'],
            [lang === 'ar' ? 'نتيجة الترخيص' : 'Licence outcome', rec.licence_outcome || '—'],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '4px 0', borderBottom: '1px solid var(--cd-border-subtle)' }}>
              <span style={{ color: 'var(--cd-text-muted)' }}>{k}:</span>
              <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-text-primary)' }}>{v}</span>
            </div>
          ))}
          {rec.reasoning && <p style={{ fontSize: 10, color: 'var(--cd-text-muted)', lineHeight: 1.6, margin: '8px 0 0' }}>{rec.reasoning.slice(0, 200)}…</p>}
        </div>
      )}

      {/* Sanctions corroboration */}
      {c.state === 'SCREENING_REVIEW' && canDecide && potentialHits.length > 0 && (
        <div style={{ padding: 14, borderRadius: 10, background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.35)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <ShieldAlert size={15} style={{ color: '#FBBF24' }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)' }}>
              {lang === 'ar' ? 'مطلوب — مراجعة مطابقة محتملة' : 'Action Required — Corroborate Potential Hit'}
            </span>
          </div>
          <p style={{ fontSize: 12, color: 'var(--cd-text-secondary)', margin: '0 0 10px', lineHeight: 1.6 }}>
            {potentialHits.length} potential sanctions match(es). Record your finding to continue the pipeline.
          </p>
          <textarea value={rationale} onChange={e => setRationale(e.target.value)}
            placeholder={lang === 'ar' ? 'مسوّغ المراجعة (مطلوب)' : 'Review rationale (required)'}
            style={{ width: '100%', minHeight: 72, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-primary)', fontSize: 12, resize: 'vertical', boxSizing: 'border-box', fontFamily: 'var(--cd-font-sans)' }}
          />
          {actionState.error && <div style={{ color: '#F87171', fontSize: 11, marginTop: 6 }}>{actionState.error}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button disabled={!rationale.trim() || !!actionState.busy} onClick={() => runAction('false-positive', `/api/v1/cases/${caseId}/sanctions-review`, { method: 'POST', body: JSON.stringify({ decision: 'FALSE_POSITIVE_CONFIRMED', rationale }) })}
              style={{ flex: 1, padding: '10px', borderRadius: 8, border: '1px solid rgba(52,211,153,0.4)', background: 'rgba(52,211,153,0.12)', color: '#34D399', fontWeight: 700, fontSize: 12, cursor: rationale.trim() ? 'pointer' : 'not-allowed', opacity: rationale.trim() ? 1 : 0.5 }}>
              {actionState.busy === 'false-positive' ? (lang === 'ar' ? 'جار…' : 'Clearing…') : (lang === 'ar' ? 'إيجابي كاذب' : 'False Positive — continue')}
            </button>
            <button disabled={!rationale.trim() || !!actionState.busy} onClick={() => runAction('sanctions-hit', `/api/v1/cases/${caseId}/sanctions-review`, { method: 'POST', body: JSON.stringify({ decision: 'SANCTIONS_HIT_CONFIRMED', rationale }) })}
              style={{ flex: 1, padding: '10px', borderRadius: 8, border: '1px solid rgba(248,113,113,0.4)', background: 'rgba(248,113,113,0.12)', color: '#F87171', fontWeight: 700, fontSize: 12, cursor: rationale.trim() ? 'pointer' : 'not-allowed', opacity: rationale.trim() ? 1 : 0.5 }}>
              {actionState.busy === 'sanctions-hit' ? (lang === 'ar' ? 'جار…' : 'Blocking…') : (lang === 'ar' ? 'تأكيد إيقاف' : 'Confirm Hit — Block')}
            </button>
          </div>
        </div>
      )}

      {/* Draft submit */}
      {c.state === 'DRAFT' && (
        <button disabled={!!actionState.busy} onClick={() => runAction('submit', `/api/v1/cases/${caseId}/submit`, { method: 'POST', body: '{}' })}
          style={{ width: '100%', padding: '12px', borderRadius: 10, border: 'none', background: 'var(--cd-accent-primary)', color: '#fff', fontWeight: 700, fontSize: 13, cursor: actionState.busy ? 'not-allowed' : 'pointer', opacity: actionState.busy ? 0.6 : 1 }}>
          {actionState.busy === 'submit' ? (lang === 'ar' ? 'جار الإرسال…' : 'Submitting…') : (lang === 'ar' ? 'إرسال للفحص' : 'Submit for Processing')}
        </button>
      )}

      {/* Resume a stalled pipeline (SCREENING/SUBMITTED) */}
      {['SCREENING', 'SUBMITTED'].includes(c.state) && (
        <div style={{ padding: 12, borderRadius: 10, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, color: 'var(--cd-text-secondary)', lineHeight: 1.6 }}>
            {lang === 'ar' ? 'لا يزال الفحص جارياً. إذا توقف التقدم، أعد تشغيل المعالجة.' : 'Screening is in progress. If it appears stuck, you can resume processing.'}
          </div>
          <button disabled={!!actionState.busy} onClick={retrigger}
            style={{ width: '100%', padding: '10px', borderRadius: 8, border: '1px solid var(--cd-accent-ring, var(--cd-border-default))', background: 'var(--cd-accent-subtle, var(--cd-bg-surface-raised))', color: 'var(--cd-accent-primary)', fontWeight: 700, fontSize: 12, cursor: actionState.busy ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: actionState.busy ? 0.6 : 1 }}>
            <RefreshCw size={13} />
            {actionState.busy === 'resume' ? (lang === 'ar' ? 'جار الاستئناف…' : 'Resuming…') : (lang === 'ar' ? 'استئناف المعالجة' : 'Resume Processing')}
          </button>
        </div>
      )}

      {/* PENDING_DECISION / AWAITING_CECO_REVIEW decision buttons */}
      {!confirmedHit && ['PENDING_DECISION', 'AWAITING_CECO_REVIEW'].includes(c.state) && canDecide && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea value={rationale} onChange={e => setRationale(e.target.value)}
            placeholder={lang === 'ar' ? 'مسوّغ القرار (مطلوب)' : 'Decision rationale (required)'}
            style={{ width: '100%', minHeight: 72, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-primary)', fontSize: 12, resize: 'vertical', boxSizing: 'border-box', fontFamily: 'var(--cd-font-sans)' }}
          />
          <button disabled={!!actionState.busy || !rationale.trim() || awaitingCeco}
            onClick={() => runAction('approve', `/api/v1/cases/${caseId}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVE', rationale }) })}
            title={awaitingCeco ? 'CECO review required before approval' : undefined}
            style={{ width: '100%', padding: '12px', borderRadius: 10, border: 'none', background: !rationale.trim() || awaitingCeco ? 'var(--cd-bg-surface-raised)' : 'rgba(52,211,153,0.15)', color: '#34D399', fontWeight: 700, fontSize: 13, cursor: !rationale.trim() || awaitingCeco ? 'not-allowed' : 'pointer', border: '1px solid rgba(52,211,153,0.3)', opacity: !rationale.trim() || awaitingCeco ? 0.5 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Fingerprint size={14} />
            {actionState.busy === 'approve' ? (lang === 'ar' ? 'جار التوقيع…' : 'Approving…') : (lang === 'ar' ? 'توقيع قرار التخليص' : 'Sign & Approve Clearance')}
          </button>
          <button disabled={!!actionState.busy || !rationale.trim()}
            onClick={() => runAction('block', `/api/v1/cases/${caseId}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'BLOCK', rationale }) })}
            style={{ width: '100%', padding: '12px', borderRadius: 10, border: '1px solid rgba(248,113,113,0.4)', background: 'rgba(248,113,113,0.1)', color: '#F87171', fontWeight: 700, fontSize: 13, cursor: !rationale.trim() ? 'not-allowed' : 'pointer', opacity: !rationale.trim() ? 0.5 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <AlertOctagon size={14} />
            {actionState.busy === 'block' ? (lang === 'ar' ? 'جار الإيقاف…' : 'Blocking…') : (lang === 'ar' ? 'إصدار أمر إيقاف رسمي' : 'Block Shipment')}
          </button>
        </div>
      )}

      {/* CECO review form */}
      {canReviewCeco && (
        <div style={{ padding: 14, borderRadius: 10, background: 'var(--cd-status-ceco-bg)', border: '1px solid var(--cd-status-ceco-border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-status-ceco-text)', fontFamily: 'var(--cd-font-mono)' }}>
            {lang === 'ar' ? 'توقيع CECO المطلوب' : 'CECO Sign-Off Required'}
          </div>
          <input value={reviewerName} onChange={e => setReviewerName(e.target.value)}
            placeholder={lang === 'ar' ? 'اسم المراجع الكامل' : 'Reviewer full name'}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-primary)', fontSize: 12, fontFamily: 'var(--cd-font-sans)' }}
          />
          <textarea value={reviewNotes} onChange={e => setReviewNotes(e.target.value)}
            placeholder={lang === 'ar' ? 'ملاحظات مراجعة CECO' : 'CECO review notes'}
            style={{ minHeight: 72, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-primary)', fontSize: 12, fontFamily: 'var(--cd-font-sans)', resize: 'vertical' }}
          />
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 11, color: 'var(--cd-text-secondary)', cursor: 'pointer' }}>
            <input type="checkbox" checked={reviewConfirmed} onChange={e => setReviewConfirmed(e.target.checked)} style={{ accentColor: '#34D399', marginTop: 1, flexShrink: 0 }} />
            <span>{lang === 'ar' ? 'لقد راجعت هذا الملف وأفوّض استمرار العملية.' : 'I have reviewed this case and authorise it to proceed to officer decision.'}</span>
          </label>
          <button disabled={!!actionState.busy || !reviewerName.trim() || !reviewNotes.trim() || !reviewConfirmed}
            onClick={() => runAction('ceco-review', `/api/v1/cases/${caseId}/ceco-review`, { method: 'POST', body: JSON.stringify({ confirmed: reviewConfirmed, reviewer_name: reviewerName, notes: reviewNotes }) })}
            style={{ width: '100%', padding: '11px', borderRadius: 8, border: '1px solid var(--cd-status-ceco-border)', background: 'var(--cd-status-ceco-bg)', color: 'var(--cd-status-ceco-text)', fontWeight: 700, fontSize: 12, cursor: !reviewerName.trim() || !reviewNotes.trim() || !reviewConfirmed ? 'not-allowed' : 'pointer', opacity: !reviewerName.trim() || !reviewNotes.trim() || !reviewConfirmed ? 0.5 : 1 }}>
            {actionState.busy === 'ceco-review' ? (lang === 'ar' ? 'جار الإرسال…' : 'Submitting…') : (lang === 'ar' ? 'إتمام مراجعة CECO' : 'Complete CECO Review')}
          </button>
        </div>
      )}

      {/* Next-step label for non-actionable states */}
      {!['SCREENING_REVIEW','PENDING_DECISION','AWAITING_CECO_REVIEW','DRAFT'].includes(c.state) && !canReviewCeco && (
        <div style={{ padding: 14, borderRadius: 10, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 6 }}>
            {lang === 'ar' ? 'الخطوة التالية' : 'Next Step'}
          </div>
          <p style={{ fontSize: 13, color: 'var(--cd-text-secondary)', margin: 0, lineHeight: 1.6 }}>
            {{
              SCREENING: lang === 'ar' ? 'الفحص جارٍ…' : 'Screening in progress…',
              REVIEW_REQUIRED: lang === 'ar' ? 'التصنيف يحتاج مراجعة بشرية.' : 'Classification needs human review.',
              APPROVED: lang === 'ar' ? 'تمت الموافقة.' : 'Case approved.',
              BLOCKED: lang === 'ar' ? 'تم الإيقاف.' : 'Case blocked.',
              FAILED: lang === 'ar' ? 'فشل المسار — افتح حالة جديدة.' : 'Pipeline failed — open a new case.',
              SCREENING_REVIEW: lang === 'ar' ? 'بانتظار المسؤول.' : 'Awaiting Compliance Officer corroboration.',
            }[c.state] || `State: ${c.state}`}
          </p>
        </div>
      )}

      {/* Action error */}
      {actionState.error && (
        <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', fontSize: 11, color: 'var(--cd-status-blocked-text)' }}>
          {actionState.error}
        </div>
      )}

      {/* Secondary actions */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button disabled={pdfBusy} onClick={downloadPdf}
          style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-primary)', fontSize: 12, fontWeight: 600, cursor: pdfBusy ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
          <Download size={12} />
          {pdfBusy ? (lang === 'ar' ? 'جار…' : 'Generating…') : (lang === 'ar' ? 'PDF' : 'PDF Report')}
        </button>
        {canEdit && (
          <>
            <button onClick={onAmend} style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-primary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              {lang === 'ar' ? 'تعديل' : 'Amend'}
            </button>
            <button onClick={cloneCase} style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-primary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              {lang === 'ar' ? 'استنساخ' : 'Clone'}
            </button>
          </>
        )}
      </div>

      {/* WORM ledger */}
      <div style={{ padding: 12, borderRadius: 10, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', fontFamily: 'var(--cd-font-mono)', display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--cd-text-muted)', fontSize: 10 }}>
          <span>WORM LEDGER</span>
          <Lock size={11} style={{ color: '#34D399' }} />
        </div>
        <div style={{ fontSize: 9, color: 'var(--cd-text-secondary)', wordBreak: 'break-all' }}>Hash: {wormHash}</div>
        <div style={{ fontSize: 9, color: '#34D399', fontWeight: 700 }}>✓ Immutable Tamper-Proof Record</div>
      </div>

      {/* BAFA criteria */}
      <div style={{ padding: 12, borderRadius: 10, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)' }}>
        <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>
          {lang === 'ar' ? 'معايير BAFA ICP' : 'BAFA ICP Criteria'}
        </div>
        {[
          { n: '04', label: lang === 'ar' ? 'فحص المعاملات وتصنيف ECCN' : 'Transaction Screening & ECCN Classification' },
          { n: '08', label: lang === 'ar' ? 'الامتثال لقوائم الحظر الدولية' : 'International Sanctions List Compliance' },
          { n: '09', label: lang === 'ar' ? 'العناية الواجبة للأطراف' : 'Third-Party & Consignee Due Diligence' },
        ].map(({ n, label }) => (
          <div key={n} style={{ fontSize: 11, color: 'var(--cd-text-secondary)', padding: '4px 0', borderBottom: '1px solid var(--cd-border-subtle)', display: 'flex', gap: 8 }}>
            <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-accent-primary)', flexShrink: 0 }}>Criterion {n}:</span>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Root ──────────────────────────────────────────────── */
export default function CaseDetail() {
  const { id } = useParams();
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const role = getSession()?.user?.role;
  const canDecide = role === 'COMPLIANCE_OFFICER';
  const canEdit   = role !== 'COMPLIANCE_VIEWER';

  const hook = useCaseDetail(id);
  const { payload, error, load, toast, showToast } = hook;
  const [amendOpen, setAmendOpen] = useState(false);
  const c = payload?.case;

  if (error) return (
    <div style={{ padding: 24 }}>
      <Link to="/cases/registry" style={{ fontSize: 12, color: 'var(--cd-accent-primary)', display: 'flex', alignItems: 'center', gap: 4 }}>
        <ArrowLeft size={13} /> {lang === 'ar' ? 'العودة للقائمة' : 'Cases'}
      </Link>
      <div style={{ marginTop: 16, padding: 16, borderRadius: 8, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)' }}>{error}</div>
    </div>
  );

  if (!payload) return (
    <div style={{ padding: 24, color: 'var(--cd-text-muted)', fontSize: 13 }}>
      {lang === 'ar' ? 'جار تحميل ملف الحالة…' : 'Loading case dossier…'}
    </div>
  );

  const agents = buildAgentConfig(payload, lang);
  const riskScore = Number(c.overall_risk_score || 0);
  const tone = riskTone(riskScore);
  const statusBadgeState = c.overall_risk === 'BLOCKED' ? 'BLOCKED' : c.state;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Toast */}
      {toast && (
        <div style={{ background: '#064E3B', borderBottom: '1px solid rgba(52,211,153,0.4)', color: '#34D399', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><CheckCircle2 size={15} />{toast}</div>
          <button onClick={() => showToast('')} style={{ border: 'none', background: 'none', color: '#34D399', cursor: 'pointer', fontFamily: 'var(--cd-font-mono)', fontSize: 11 }}>DISMISS</button>
        </div>
      )}

      {/* Top nav */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <Link to="/cases/registry" style={{ color: 'var(--cd-text-muted)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4, fontWeight: 500 }}>
            <ArrowLeft size={13} style={{ transform: lang === 'ar' ? 'rotate(180deg)' : 'none' }} />
            {lang === 'ar' ? 'القائمة' : 'Cases'}
          </Link>
          <span style={{ color: 'var(--cd-border-default)' }}>/</span>
          <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-text-primary)' }}>{c.case_ref}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {['COMPLIANCE_OFFICER','COMPLIANCE_ADMIN','SUPER_ADMIN'].includes(role) && (
            <Link to={`/cases/${id}/monitor`} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 12, textDecoration: 'none', fontWeight: 500 }}>
              {lang === 'ar' ? 'المراقب المباشر' : 'Live Monitor'}
            </Link>
          )}
        </div>
      </div>

      {/* Case header */}
      <div style={{ padding: '16px 20px 14px', display: 'grid', gridTemplateColumns: '1fr auto', gap: 20, alignItems: 'start', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
            <h1 style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 22, fontWeight: 800, color: 'var(--cd-text-primary)', margin: 0 }}>{c.case_ref}</h1>
            <StatusBadge status={statusBadgeState} />
            {c.ceco_review_required && <span className="cd-badge cd-badge-ceco"><ShieldAlert size={11} /><span>§18/19 AWG</span></span>}
            {c.requires_rescreen && <span className="cd-badge cd-badge-pending"><RefreshCw size={11} /><span>Rescreen Required</span></span>}
          </div>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
            {[
              [lang === 'ar' ? 'الوجهة' : 'Destination', c.destination_country],
              [lang === 'ar' ? 'الاستخدام النهائي' : 'End Use', c.declared_end_use || c.stated_end_use],
              [lang === 'ar' ? 'تاريخ الإنشاء' : 'Created', `${fmt(c.created_at)} · ${timeAgo(c.created_at)}`],
            ].map(([k, v]) => (
              <div key={k}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{k}</div>
                <div style={{ fontSize: 12, color: 'var(--cd-text-primary)', marginTop: 2 }}>{v || '—'}</div>
              </div>
            ))}
          </div>
        </div>
        {/* Risk read-out */}
        <div style={{ textAlign: 'center', padding: '12px 20px', borderRadius: 12, background: 'var(--cd-bg-surface-raised)', border: `1px solid ${tone.color}55`, minWidth: 110 }}>
          <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{lang === 'ar' ? 'المخاطر' : 'Risk'}</div>
          <div style={{ fontSize: 30, fontWeight: 800, color: tone.color, fontFamily: 'var(--cd-font-mono)', lineHeight: 1.1 }}>
            {c.overall_risk === 'BLOCKED' ? '100' : c.overall_risk_score ? c.overall_risk_score : '—'}
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, color: tone.color }}>{c.overall_risk === 'BLOCKED' ? 'HIGH' : c.overall_risk_score ? tone.label : 'PENDING'}</div>
        </div>
      </div>

      {/* Current state → next action → responsible role */}
      <NextActionBanner state={c.state} lang={lang} />

      {/* Main 2-column body */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 0, padding: '20px', alignItems: 'start', maxWidth: 1400 }}>

        {/* Left: pipeline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 20 }}>
          <Stepper agents={agents} lang={lang} live={hook.live} />
          <FactsPanel payload={payload} canEdit={canEdit} lang={lang} caseId={id} onApplied={load} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {agents.map(a => <AgentRow key={a.id} a={a} lang={lang} />)}
          </div>
        </div>

        {/* Right: sticky action panel */}
        <div style={{ position: 'sticky', top: 20 }}>
          <ActionPanel
            payload={payload} lang={lang} caseId={id}
            role={role} canDecide={canDecide} canEdit={canEdit}
            {...hook}
            onAmend={() => setAmendOpen(true)}
          />
        </div>
      </div>

      <AmendDialog
        open={amendOpen}
        caseRecord={c}
        lang={lang}
        busy={hook.actionState.busy === 'amend'}
        onSubmit={hook.amendCase}
        onClose={() => setAmendOpen(false)}
      />

      {/* Supplementary panels */}
      <div style={{ borderTop: '1px solid var(--cd-border-default)', padding: '0 20px 32px', display: 'flex', flexDirection: 'column', gap: 20, marginTop: 8 }}>
        <CaseEvaluation evaluation={payload.evaluation} />
        <RecommendedActionsPanel actions={hook.actions} canEdit={canEdit} onRefresh={hook.loadActions} />
        {canEdit && <RedFlagPanel caseId={id} caseState={c.state} />}
        {canEdit && <CatchAllPanel caseId={id} initialAssessment={c.catch_all_assessment} caseRecord={c} />}
      </div>
    </div>
  );
}
