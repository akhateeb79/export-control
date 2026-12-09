'use strict';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, Activity, Terminal, CheckCircle2, AlertOctagon,
  Clock, RotateCcw, RefreshCw, Download, Settings2, Copy,
  Cpu, ShieldCheck, Layers
} from 'lucide-react';
import { apiFetch, apiFetchRaw } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';

/* ─── constants ────────────────────────────────────────── */
const EVENT_NAMES = ['snapshot','agent_started','agent_completed','agent_failed','agent_retrying','state_changed','case_blocked','recommendation_ready','actions_generated','ceco_gate_triggered','heartbeat','stream_closed'];

const AGENT_DEFS = [
  { id: 1, key: 'DOCUMENT',              labelEn: 'Document Intelligence',       labelAr: 'استخراج المستندات',      short: 'DOC' },
  { id: 2, key: 'SANCTIONS',             labelEn: 'Sanctions Screening',         labelAr: 'فحص العقوبات',           short: 'SANC' },
  { id: 3, key: 'CLASSIFIER_EXTRACTION', labelEn: 'Product Classification',      labelAr: 'تصنيف المنتجات',         short: 'CLS-X' },
  { id: 4, key: 'CLASSIFIER_REASONING',  labelEn: 'Classification Reasoning',    labelAr: 'استدلال التصنيف',        short: 'CLS-R' },
  { id: 5, key: 'END_USER',              labelEn: 'End-User Assessment',         labelAr: 'تقييم المستخدم النهائي', short: 'EU' },
  { id: 6, key: 'END_USE',               labelEn: 'End-Use Assessment',          labelAr: 'تقييم الاستخدام النهائي',short: 'USE' },
  { id: 7, key: 'RISK',                  labelEn: 'Risk Scoring Matrix',         labelAr: 'مصفوفة المخاطر',         short: 'RISK' },
  { id: 8, key: 'LICENCE',               labelEn: 'Licence Determination',       labelAr: 'تحديد الترخيص',          short: 'LIC' },
  { id: 9, key: 'RECOMMENDATION',        labelEn: 'Unified Recommendation',      labelAr: 'التوصية الموحدة',        short: 'REC' },
];

const DEFAULT_SETTINGS = {
  showInput: true, showFindings: true, showConfidence: true,
  showDuration: true, showAudit: true, verbose: false,
  timeMode: 'absolute', confidenceMode: 'percentage',
};

/* ─── terminal palette (hardcoded — Bloomberg aesthetic) ── */
const T = {
  bg:        '#070A0F',
  bgPanel:   '#0C121E',
  bgSurface: '#0A0E17',
  bgRaised:  '#0E1524',
  border:    '#1E293B',
  borderDim: '#111827',
  text:      '#E2E8F0',
  textMuted: '#94A3B8',
  textDim:   '#64748B',
  textFaint: '#334155',
  green:     '#34D399',
  greenDim:  'rgba(52,211,153,0.15)',
  greenBdr:  'rgba(52,211,153,0.35)',
  amber:     '#FBBF24',
  amberDim:  'rgba(251,191,36,0.15)',
  amberBdr:  'rgba(251,191,36,0.35)',
  red:       '#F87171',
  redDim:    'rgba(248,113,113,0.15)',
  redBdr:    'rgba(248,113,113,0.35)',
  blue:      '#60A5FA',
  blueDim:   'rgba(96,165,250,0.15)',
  blueBdr:   'rgba(96,165,250,0.35)',
};

/* ─── helpers ──────────────────────────────────────────── */
function fmtDate(v) {
  return v ? new Date(v).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'medium' }) : '—';
}
function fmtDur(ms) {
  if (ms == null) return '—';
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}
function fmtElapsed(ms) {
  const t = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h
    ? `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`
    : `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
function conf(v, mode) {
  if (v == null) return '—';
  if (mode === 'raw')   return Number(v).toFixed(2);
  if (mode === 'label') return Number(v) >= 0.8 ? 'HIGH' : Number(v) >= 0.55 ? 'MEDIUM' : 'LOW';
  return `${Math.round(Number(v) * 100)}%`;
}
function stateIcon(s) {
  if (s === 'COMPLETED') return '✓';
  if (s === 'FAILED' || s === 'BLOCKED') return '✕';
  if (s === 'RUNNING') return '●';
  return '○';
}
function logLevelStyle(level) {
  const map = {
    ERROR:   { background: '#3B0A0A', color: T.red,   border: `1px solid ${T.redBdr}` },
    WARN:    { background: '#3B2800', color: T.amber,  border: `1px solid ${T.amberBdr}` },
    SUCCESS: { background: '#022C22', color: T.green,  border: `1px solid ${T.greenBdr}` },
    INFO:    { background: T.blueDim, color: T.blue,   border: `1px solid ${T.blueBdr}` },
  };
  return map[level] || map.INFO;
}

async function dlFile(path, filename) {
  const r = await apiFetchRaw(path);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ─── S: 9-cell agent step grid ────────────────────────── */
function AgentStepGrid({ agents, lang }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(9, 1fr)', gap: 6 }}>
      {AGENT_DEFS.map((def) => {
        const live = agents.find(a => a.agent_type === def.key || a.agent_code === def.key);
        const status = live?.status || 'WAITING';
        const isCurrent = status === 'RUNNING';
        const isDone    = status === 'COMPLETED';
        const isFailed  = status === 'FAILED' || status === 'BLOCKED';
        const border    = isCurrent ? T.blue : isDone ? T.green : isFailed ? T.red : T.border;
        const bg        = isCurrent ? T.blueDim : isDone ? T.greenDim : isFailed ? T.redDim : T.bgRaised;
        const textColor = isCurrent ? T.blue : isDone ? T.green : isFailed ? T.red : T.textDim;

        return (
          <div key={def.id} style={{ padding: '10px 8px', borderRadius: 6, border: `1px solid ${border}`, background: bg, transition: 'all 0.3s', display: 'flex', flexDirection: 'column', gap: 5, animation: isCurrent ? 'pulse 1.5s infinite' : 'none', minHeight: 90 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 9, fontWeight: 700, color: T.textDim, fontFamily: 'monospace' }}>0{def.id}</span>
              {isCurrent ? <Clock size={11} style={{ color: T.blue, animation: 'spin 1s linear infinite' }} />
                : isDone  ? <CheckCircle2 size={11} style={{ color: T.green }} />
                : isFailed? <AlertOctagon size={11} style={{ color: T.red }} />
                : <span style={{ width: 7, height: 7, borderRadius: '50%', background: T.textFaint, display: 'block' }} />}
            </div>
            <div style={{ fontSize: 10, fontWeight: 700, color: T.text, lineHeight: 1.3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
              {lang === 'ar' ? def.labelAr : def.labelEn}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: T.textDim, fontFamily: 'monospace' }}>
              <span>{def.short}</span>
              <span style={{ color: textColor, fontWeight: isDone ? 700 : 400 }}>
                {isDone ? fmtDur(live?.duration_ms) : isCurrent ? 'RUNNING' : status}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ─── S: agent card (expanded detail) ──────────────────── */
function AgentCard({ agent, settings, lang }) {
  const [open, setOpen] = useState(false);
  const result = agent.result || {};
  const statusColor = agent.status === 'COMPLETED' ? T.green : agent.status === 'FAILED' || agent.status === 'BLOCKED' ? T.red : agent.status === 'RUNNING' ? T.blue : T.textDim;

  return (
    <div style={{ borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel, overflow: 'hidden', transition: 'border-color 0.15s' }}>
      {/* Header row */}
      <div
        onClick={() => setOpen(o => !o)}
        style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', gap: 10 }}
        onMouseEnter={e => e.currentTarget.parentElement.style.borderColor = T.textDim}
        onMouseLeave={e => e.currentTarget.parentElement.style.borderColor = T.border}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ width: 22, height: 22, borderRadius: '50%', border: `1px solid ${T.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontFamily: 'monospace', fontWeight: 700, color: T.textDim, flexShrink: 0 }}>
            {agent.execution_order || '?'}
          </span>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.text, fontFamily: 'monospace' }}>{agent.agent_name}</div>
            <div style={{ fontSize: 10, color: T.textDim }}>{agent.agent_version || '—'} · {agent.model_used || '—'}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {settings.showDuration && <span style={{ fontSize: 10, fontFamily: 'monospace', color: T.textMuted }}>{fmtDur(agent.duration_ms)}</span>}
          {settings.showConfidence && <span style={{ fontSize: 10, fontFamily: 'monospace', color: T.green }}>{conf(result.confidence_score, settings.confidenceMode)}</span>}
          <span style={{ fontSize: 11, fontFamily: 'monospace', fontWeight: 700, color: statusColor }}>{stateIcon(agent.status)} {agent.status}</span>
        </div>
      </div>

      {/* Expanded body */}
      {open && (
        <div style={{ borderTop: `1px solid ${T.borderDim}`, padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Meta */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 10, color: T.textMuted, fontFamily: 'monospace' }}>
            <span>Started: {fmtDate(agent.started_at)}</span>
            <span>Completed: {fmtDate(agent.completed_at)}</span>
            {settings.showDuration && <span>Duration: {fmtDur(agent.duration_ms)}</span>}
          </div>

          {/* Key findings */}
          {settings.showFindings && result.key_findings?.length > 0 && (
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: T.textDim, marginBottom: 6 }}>
                {lang === 'ar' ? 'النتائج الرئيسية' : 'Key Findings'}
              </div>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {result.key_findings.map((f, i) => (
                  <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 11, color: T.textMuted }}>
                    <span style={{ color: T.blue, flexShrink: 0 }}>›</span>{f}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Error */}
          {agent.error && (
            <div style={{ padding: '8px 12px', borderRadius: 6, background: T.redDim, border: `1px solid ${T.redBdr}`, fontSize: 11 }}>
              <strong style={{ color: T.red }}>{agent.error.error_code}</strong>
              <p style={{ color: T.textMuted, marginTop: 4 }}>{agent.error.error_message || 'Agent execution failed.'}</p>
            </div>
          )}

          {/* Details toggles */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {settings.verbose && (
              <details style={{ fontSize: 10 }}>
                <summary style={{ cursor: 'pointer', color: T.textDim, marginBottom: 4 }}>Full output</summary>
                <pre style={{ background: T.bgRaised, padding: 8, borderRadius: 4, overflowX: 'auto', color: T.textMuted, fontSize: 10, maxHeight: 200 }}>{JSON.stringify(result.full_output || {}, null, 2)}</pre>
              </details>
            )}
            {settings.showInput && (
              <details style={{ fontSize: 10 }}>
                <summary style={{ cursor: 'pointer', color: T.textDim, marginBottom: 4 }}>Input summary</summary>
                <pre style={{ background: T.bgRaised, padding: 8, borderRadius: 4, overflowX: 'auto', color: T.textMuted, fontSize: 10, maxHeight: 200 }}>{JSON.stringify(result.input_data || {}, null, 2)}</pre>
              </details>
            )}
            {settings.showAudit && (agent.audit_events?.length > 0) && (
              <details style={{ fontSize: 10 }}>
                <summary style={{ cursor: 'pointer', color: T.textDim, marginBottom: 4 }}>Audit events ({agent.audit_events.length})</summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, maxHeight: 160, overflowY: 'auto' }}>
                  {agent.audit_events.map((ev, i) => (
                    <div key={ev.id || i} style={{ display: 'flex', gap: 8, fontSize: 10, fontFamily: 'monospace', padding: '3px 6px', borderRadius: 3, background: T.bgRaised }}>
                      <span style={{ color: T.textDim, flexShrink: 0 }}>{fmtDate(ev.timestamp)}</span>
                      <strong style={{ color: T.blue, flexShrink: 0 }}>{ev.event_type}</strong>
                      <span style={{ color: T.textMuted }}>{ev.detail}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── S: log line ───────────────────────────────────────── */
function LogLine({ event, index }) {
  const lvlStyle = logLevelStyle(event.event_type?.includes('FAIL') || event.event_type?.includes('BLOCK') ? 'ERROR' : event.event_type?.includes('COMPLETE') ? 'SUCCESS' : event.event_type?.includes('AGENT') ? 'INFO' : 'INFO');
  const ts = event.occurred_at || event.received_at || '';
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '3px 0', borderBottom: `1px solid ${T.borderDim}`, fontSize: 11, fontFamily: 'monospace' }}>
      <span style={{ color: T.textDim, flexShrink: 0, minWidth: 80 }}>{ts ? new Date(ts).toISOString().slice(11, 23) : `+${index}`}</span>
      <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 3, flexShrink: 0, ...lvlStyle }}>
        {event.event_type || 'LOG'}
      </span>
      <span style={{ color: T.textMuted, wordBreak: 'break-all', flex: 1 }}>
        {event.rationale || event.detail || JSON.stringify(event.after_state || {}).slice(0, 200)}
      </span>
    </div>
  );
}

/* ─── S: summary sidebar ────────────────────────────────── */
function SummarySidebar({ snapshot, elapsed, settings, lang }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
      {/* Case summary */}
      <div style={{ padding: 12, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel }}>
        <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: T.textDim, marginBottom: 8 }}>
          {lang === 'ar' ? 'ملخص الحالة' : 'Case Summary'}
        </div>
        <div style={{ fontSize: 16, fontWeight: 800, fontFamily: 'monospace', color: T.text, marginBottom: 4 }}>{snapshot.case_ref}</div>
        <div style={{ fontSize: 10, color: T.textDim, marginBottom: 10 }}>{fmtDate(snapshot.submitted_at)}</div>

        {/* Elapsed timer */}
        <div style={{ textAlign: 'center', padding: '10px 0', borderTop: `1px solid ${T.border}`, borderBottom: `1px solid ${T.border}`, margin: '8px 0' }}>
          <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'monospace', color: T.green, tabularNums: true }}>{fmtElapsed(elapsed)}</div>
          <div style={{ fontSize: 9, color: T.textDim, marginTop: 2 }}>ELAPSED</div>
        </div>

        {[
          [lang === 'ar' ? 'الحالة الراهنة' : 'State',      snapshot.case_state],
          [lang === 'ar' ? 'درجة المخاطرة' : 'Risk score',  snapshot.overall_risk_score ?? '—'],
          [lang === 'ar' ? 'الثقة الموزونة' : 'Confidence', conf(snapshot.weighted_confidence, settings.confidenceMode)],
          [lang === 'ar' ? 'عامل الخطر الأول' : 'Top risk', snapshot.primary_risk_factor || '—'],
          [lang === 'ar' ? 'التوصية' : 'Recommendation',    snapshot.recommendation || 'Pending'],
          [lang === 'ar' ? 'جودة القرار' : 'Decision grade', snapshot.decision_quality_grade ? `${snapshot.decision_quality_grade} (${snapshot.decision_quality_score})` : '—'],
        ].map(([k, v]) => (
          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, padding: '4px 0', borderBottom: `1px solid ${T.borderDim}`, gap: 8 }}>
            <span style={{ color: T.textDim }}>{k}</span>
            <span style={{ color: T.text, fontFamily: 'monospace', fontWeight: 600, textAlign: 'end', wordBreak: 'break-word', maxWidth: '60%' }}>{v}</span>
          </div>
        ))}
      </div>

      {/* State timeline */}
      <div style={{ padding: 12, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel }}>
        <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: T.textDim, marginBottom: 10 }}>
          {lang === 'ar' ? 'الجدول الزمني' : 'Execution Timeline'}
        </div>
        {(snapshot.state_timeline || (snapshot.sequence_log || []).filter(e => e.from_state || e.to_state)).map((ev, i) => (
          <div key={ev.id || i} style={{ display: 'flex', gap: 8, marginBottom: 8, position: 'relative' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: T.blue, flexShrink: 0, marginTop: 2 }} />
              {i < ((snapshot.state_timeline || []).length - 1) && <div style={{ width: 1, flex: 1, background: T.border, margin: '3px 0' }} />}
            </div>
            <div style={{ paddingBottom: 8 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: T.text, fontFamily: 'monospace' }}>{ev.to_state || ev.event_type}</div>
              <div style={{ fontSize: 9, color: T.textDim }}>{fmtDate(ev.changed_at || ev.timestamp)}</div>
              {ev.detail && <div style={{ fontSize: 9, color: T.textDim, marginTop: 2 }}>{ev.detail}</div>}
            </div>
          </div>
        ))}
      </div>

      {/* Duration breakdown */}
      <div style={{ padding: 12, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel }}>
        <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: T.textDim, marginBottom: 10 }}>
          {lang === 'ar' ? 'توزيع الأوقات' : 'Duration Breakdown'}
        </div>
        {snapshot.agents.filter(a => a.duration_ms != null).map(a => {
          const maxMs = Math.max(...snapshot.agents.map(x => x.duration_ms || 0), 1);
          const pct = Math.max(4, (a.duration_ms / maxMs) * 100);
          return (
            <div key={a.agent_type} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, fontSize: 10 }}>
              <span style={{ color: T.textDim, fontFamily: 'monospace', width: 60, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.agent_type}</span>
              <div style={{ flex: 1, height: 4, background: T.bgRaised, borderRadius: 2 }}>
                <div style={{ height: '100%', width: `${pct}%`, background: T.blue, borderRadius: 2, transition: 'width 0.5s' }} />
              </div>
              <span style={{ color: T.textMuted, fontFamily: 'monospace', flexShrink: 0 }}>{fmtDur(a.duration_ms)}</span>
            </div>
          );
        })}
      </div>

      {/* Action summary */}
      <div style={{ padding: 12, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel }}>
        <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: T.textDim, marginBottom: 10 }}>
          {lang === 'ar' ? 'الإجراءات الموصى بها' : 'Recommended Actions'}
        </div>
        {[
          { label: lang === 'ar' ? 'فورية' : 'Immediate', value: snapshot.recommended_actions?.immediate_count || 0, color: T.red },
          { label: lang === 'ar' ? 'متابعة' : 'Follow-up', value: snapshot.recommended_actions?.follow_up_count || 0, color: T.amber },
          { label: lang === 'ar' ? 'برنامجية' : 'Programme', value: snapshot.recommended_actions?.programme_count || 0, color: T.blue },
        ].map(({ label, value, color }) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '4px 0', borderBottom: `1px solid ${T.borderDim}` }}>
            <span style={{ color: T.textMuted }}>{label}</span>
            <span style={{ fontFamily: 'monospace', fontWeight: 700, color }}>{value}</span>
          </div>
        ))}
        <Link to="/recommended-actions" style={{ display: 'block', fontSize: 10, color: T.blue, marginTop: 8, textDecoration: 'none' }}>
          {lang === 'ar' ? 'عرض كل الإجراءات ←' : 'View all actions →'}
        </Link>
      </div>
    </div>
  );
}

/* ─── Root ──────────────────────────────────────────────── */
export default function CaseMonitor() {
  const { id } = useParams();
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';

  const [snapshot, setSnapshot] = useState(null);
  const [events, setEvents]     = useState([]);
  const [conn, setConn]         = useState('connecting');
  const [loading, setLoading]   = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter]     = useState('ALL');
  const [sort, setSort]         = useState('order');
  const [search, setSearch]     = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [eventFilter, setEventFilter] = useState('ALL');
  const [agentFilter, setAgentFilter] = useState('');
  const [compactView, setCompactView] = useState(false);
  const [clock, setClock]       = useState(Date.now());
  const [lastUpdated, setLastUpdated] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState(() => {
    try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('case-monitor-settings') || '{}') }; }
    catch { return DEFAULT_SETTINGS; }
  });

  const logRef       = useRef(null);
  const reconnectRef = useRef(null);

  const validId = id && id !== 'undefined' && id !== 'null';

  async function load() {
    if (!validId) {
      setLoading(false); setLoadError('No case selected — open this monitor from a case.'); setConn('error');
      return;
    }
    try {
      const r = await apiFetch(`/api/v1/cases/${id}/monitor/snapshot`);
      setSnapshot(r); setLastUpdated(new Date()); setLoading(false); setLoadError('');
    } catch (e) {
      setLoading(false); setLoadError(errorMessage(e)); setConn('error');
    }
  }

  useEffect(() => { load(); }, [id]);
  useEffect(() => { const t = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { localStorage.setItem('case-monitor-settings', JSON.stringify(settings)); }, [settings]);

  // SSE connection
  useEffect(() => {
    if (!snapshot || snapshot.terminal) {
      if (snapshot?.terminal) setConn('completed');
      return;
    }
    let cancelled = false, source, delay = 1000;
    function connect() {
      if (cancelled) return;
      const cid = `${id}-${crypto.randomUUID?.() || Date.now()}`;
      source = new EventSource(`/api/v1/cases/${id}/monitor/stream?client_id=${encodeURIComponent(cid)}`);
      source.onopen = () => { delay = 1000; setConn('live'); };
      const recv = (msg) => {
        if (cancelled) return;
        try {
          const data = JSON.parse(msg.data);
          setLastUpdated(new Date());
          if (msg.type === 'snapshot')      setSnapshot(data);
          if (msg.type === 'stream_closed') setConn('completed');
          if (!['heartbeat','snapshot'].includes(msg.type)) setEvents(cur => [...cur.slice(-499), { type: msg.type, data, received_at: new Date().toISOString() }]);
          if (!['heartbeat','snapshot','stream_closed'].includes(msg.type)) load();
        } catch {}
      };
      EVENT_NAMES.forEach(n => source.addEventListener(n, recv));
      source.onerror = () => {
        source.close();
        if (cancelled) return;
        setConn('reconnecting');
        reconnectRef.current = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      };
    }
    connect();
    return () => { cancelled = true; clearTimeout(reconnectRef.current); source?.close(); };
  }, [id, snapshot?.terminal]);

  // Auto-scroll log
  useEffect(() => {
    if (autoScroll && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [events, autoScroll]);

  const visibleAgents = useMemo(() => {
    let r = (snapshot?.agents || []).filter(a => filter === 'ALL' || a.status === filter);
    if (sort === 'duration')   r = [...r].sort((a, b) => (b.duration_ms || 0) - (a.duration_ms || 0));
    if (sort === 'confidence') r = [...r].sort((a, b) => (b.result?.confidence_score || 0) - (a.result?.confidence_score || 0));
    return r;
  }, [snapshot, filter, sort]);

  const auditLog = useMemo(() => {
    const src = [
      ...(snapshot?.audit_trail || []),
      ...events.map(ev => ({ event_type: ev.type, occurred_at: ev.received_at, rationale: ev.data?.detail || ev.data?.trigger, after_state: ev.data })),
    ];
    const q = search.trim().toLowerCase();
    return src.filter(ev => {
      const matchType  = eventFilter === 'ALL' || (eventFilter === 'AGENT' && String(ev.event_type).includes('AGENT')) || (eventFilter === 'STATE' && String(ev.event_type).includes('STATE')) || (eventFilter === 'ERROR' && String(ev.event_type).includes('FAIL')) || (eventFilter === 'AUDIT' && !String(ev.event_type).includes('AGENT'));
      const matchAgent = !agentFilter || ev.agent === agentFilter || ev.after_state?.agent === agentFilter || ev.after_state?.agent_code === agentFilter;
      return matchType && matchAgent && (!q || JSON.stringify(ev).toLowerCase().includes(q));
    });
  }, [snapshot, events, search, eventFilter, agentFilter]);

  const updateSetting = (k, v) => setSettings(s => ({ ...s, [k]: v }));
  const saveDefaults  = async () => { try { await apiFetch('/api/v1/users/me/notification-preferences', { method: 'PATCH', body: JSON.stringify({ preferences: { CASE_MONITOR_DISPLAY: settings } }) }); } catch {} };

  /* loading / error states */
  if (loading) return (
    <div style={{ height: '100vh', background: T.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.green, fontFamily: 'monospace', fontSize: 14 }}>
      <span style={{ animation: 'pulse 1.5s infinite' }}>Initialising live telemetry stream…</span>
    </div>
  );
  if (loadError) return (
    <div style={{ height: '100vh', background: T.bg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: T.red, fontFamily: 'monospace', gap: 12 }}>
      <AlertOctagon size={24} />
      <span>{loadError}</span>
      <button onClick={load} style={{ padding: '6px 16px', background: T.bgPanel, border: `1px solid ${T.border}`, color: T.textMuted, borderRadius: 4, cursor: 'pointer', fontFamily: 'monospace', fontSize: 12 }}>Retry</button>
    </div>
  );
  if (!snapshot) return null;

  const elapsed = snapshot.terminal ? snapshot.elapsed_ms : Math.max(0, clock - new Date(snapshot.submitted_at).getTime());
  const connColor = conn === 'live' ? T.green : conn === 'completed' ? T.blue : conn === 'reconnecting' ? T.amber : T.textDim;
  const connLabel = { live: 'LIVE', completed: 'COMPLETE', reconnecting: 'RECONNECTING', connecting: 'CONNECTING', error: 'OFFLINE' }[conn] || conn.toUpperCase();

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: T.bg, color: T.text, fontFamily: 'monospace', overflow: 'hidden', fontSize: 12 }}>

      {/* Bloomberg-style terminal topbar */}
      <div style={{ height: 48, borderBottom: `1px solid ${T.border}`, background: T.bgSurface, padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, gap: 12 }}>
        {/* Left: back + identity */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to={`/cases/${id}`} style={{ display: 'flex', alignItems: 'center', gap: 4, color: T.textMuted, textDecoration: 'none', fontSize: 11 }}
            onMouseEnter={e => e.currentTarget.style.color = T.text}
            onMouseLeave={e => e.currentTarget.style.color = T.textMuted}
          >
            <ArrowLeft size={13} style={{ transform: lang === 'ar' ? 'rotate(180deg)' : 'none' }} />
            {lang === 'ar' ? 'إنهاء المراقب' : 'Exit Monitor'}
          </Link>
          <span style={{ color: T.textFaint }}>|</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: connColor, animation: conn === 'live' ? 'ping 1.5s infinite' : 'none', flexShrink: 0 }} />
            <span style={{ fontWeight: 700, fontSize: 11, color: T.text, letterSpacing: '0.08em' }}>CONTROL DESK LIVE TELEMETRY ENGINE</span>
            <span style={{ fontSize: 9, color: T.textDim, background: T.bgPanel, border: `1px solid ${T.border}`, padding: '1px 6px', borderRadius: 3 }}>NODE-GULF-01</span>
          </div>
        </div>

        {/* Center: telemetry metrics */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 11, color: T.textMuted }}>
          <div>P95 LATENCY: <span style={{ color: T.text, fontWeight: 700 }}>{fmtDur(snapshot.agents.reduce((s, a) => s + (a.duration_ms || 0), 0))}</span></div>
          <div>AGENTS: <span style={{ color: T.green, fontWeight: 700 }}>{snapshot.agents.filter(a => a.status === 'COMPLETED').length}/9</span></div>
          <div>ACTIVE PACKET: <span style={{ color: T.blue, fontWeight: 700 }}>{snapshot.case_ref}</span></div>
          <div style={{ color: connColor, fontWeight: 700 }}>{connLabel}</div>
        </div>

        {/* Right: actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {[
            { label: lang === 'ar' ? 'نسخ' : 'Copy', icon: <Copy size={12} />, action: () => navigator.clipboard?.writeText(window.location.href) },
            { label: lang === 'ar' ? 'تحديث' : 'Refresh', icon: <RefreshCw size={12} />, action: load },
            { label: lang === 'ar' ? 'إعدادات' : 'Config', icon: <Settings2 size={12} />, action: () => setSettingsOpen(o => !o) },
            { label: 'JSON', icon: <Download size={12} />, action: () => dlFile(`/api/v1/cases/${id}/monitor/export`, `case-monitor-${snapshot.case_ref}.json`) },
            { label: 'PDF',  icon: <Download size={12} />, action: () => dlFile(`/api/v1/cases/${id}/monitor/pdf`,    `case-monitor-${snapshot.case_ref}.pdf`) },
          ].map(({ label, icon, action }) => (
            <button key={label} onClick={action} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 4, border: `1px solid ${T.border}`, background: T.bgPanel, color: T.textMuted, cursor: 'pointer', fontSize: 10 }}
              onMouseEnter={e => e.currentTarget.style.color = T.text}
              onMouseLeave={e => e.currentTarget.style.color = T.textMuted}
            >
              {icon}{label}
            </button>
          ))}
        </div>
      </div>

      {/* Main 3-column body */}
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '220px 1fr 280px', minHeight: 0, overflow: 'hidden' }}>

        {/* Col 1: Case summary sidebar */}
        <div style={{ borderRight: `1px solid ${T.border}`, padding: 12, overflowY: 'auto', background: T.bgSurface }}>
          <SummarySidebar snapshot={snapshot} elapsed={elapsed} settings={settings} lang={lang} />
        </div>

        {/* Col 2: Agent pipeline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0, overflowY: 'auto', padding: 16 }}>

          {/* Settings panel */}
          {settingsOpen && (
            <div style={{ marginBottom: 12, padding: 12, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 8, fontSize: 11 }}>
              {[
                ['showInput',      lang === 'ar' ? 'إظهار ملخص الإدخال' : 'Show input summaries'],
                ['showFindings',   lang === 'ar' ? 'إظهار النتائج الرئيسية' : 'Show key findings'],
                ['showConfidence', lang === 'ar' ? 'إظهار الثقة' : 'Show confidence'],
                ['showDuration',   lang === 'ar' ? 'إظهار المدة' : 'Show duration'],
                ['showAudit',      lang === 'ar' ? 'إظهار أحداث التدقيق' : 'Show audit events'],
                ['verbose',        lang === 'ar' ? 'الإخراج الكامل' : 'Verbose full output'],
              ].map(([key, label]) => (
                <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: T.textMuted }}>
                  <input type="checkbox" checked={settings[key]} onChange={e => updateSetting(key, e.target.checked)} style={{ accentColor: T.blue }} />
                  {label}
                </label>
              ))}
              <div style={{ display: 'flex', gap: 8, gridColumn: '1 / -1' }}>
                <button onClick={saveDefaults} style={{ padding: '4px 12px', borderRadius: 4, background: T.blue, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 10, fontFamily: 'monospace' }}>Save defaults</button>
                <button onClick={() => setSettings(DEFAULT_SETTINGS)} style={{ padding: '4px 12px', borderRadius: 4, background: T.bgRaised, color: T.textMuted, border: `1px solid ${T.border}`, cursor: 'pointer', fontSize: 10, fontFamily: 'monospace' }}>Reset</button>
              </div>
            </div>
          )}

          {/* Step grid */}
          <div style={{ marginBottom: 14, padding: 14, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bgPanel }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: T.text }}>
                {lang === 'ar' ? 'حالة تنفيذ الوكلاء التسعة' : 'Sequential 9-Agent Execution Pipeline'}
              </span>
              <span style={{ fontSize: 10, color: T.textDim }}>STEP {snapshot.agents.filter(a => a.status === 'COMPLETED').length} / 9 · {conn === 'live' ? 'PROCESSING' : 'IDLE'}</span>
            </div>
            <AgentStepGrid agents={snapshot.agents} lang={lang} />
          </div>

          {/* Filter + sort controls */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12, alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 2, background: T.bgPanel, border: `1px solid ${T.border}`, borderRadius: 5, padding: 3 }}>
              {['ALL','COMPLETED','RUNNING','WAITING','FAILED','BLOCKED'].map(f => (
                <button key={f} onClick={() => setFilter(f)} style={{ padding: '3px 8px', borderRadius: 4, border: 'none', cursor: 'pointer', fontSize: 9, fontFamily: 'monospace', fontWeight: 700, background: filter === f ? T.blue : 'transparent', color: filter === f ? '#fff' : T.textDim, transition: 'all 0.15s' }}>
                  {f}
                </button>
              ))}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, color: T.textMuted }}>
              Sort:
              <select value={sort} onChange={e => setSort(e.target.value)} style={{ background: T.bgPanel, border: `1px solid ${T.border}`, color: T.textMuted, borderRadius: 4, padding: '2px 6px', fontSize: 10, fontFamily: 'monospace' }}>
                <option value="order">Order</option>
                <option value="duration">Duration</option>
                <option value="confidence">Confidence</option>
              </select>
            </label>
            <button onClick={() => setCompactView(v => !v)} style={{ padding: '3px 10px', borderRadius: 4, border: `1px solid ${T.border}`, background: T.bgPanel, color: T.textMuted, cursor: 'pointer', fontSize: 10, fontFamily: 'monospace' }}>
              {compactView ? 'Card view' : 'Compact'}
            </button>
          </div>

          {/* Compact table or cards */}
          {compactView ? (
            <div style={{ fontSize: 10, fontFamily: 'monospace' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '30px 1fr 80px 100px 60px 70px 1fr', gap: 8, padding: '4px 8px', background: T.bgPanel, borderRadius: '4px 4px 0 0', fontWeight: 700, color: T.textDim }}>
                {['#','Agent','Status','Started','Dur','Conf','Summary'].map(h => <span key={h}>{h}</span>)}
              </div>
              {visibleAgents.map(a => (
                <div key={a.agent_type} style={{ display: 'grid', gridTemplateColumns: '30px 1fr 80px 100px 60px 70px 1fr', gap: 8, padding: '5px 8px', borderBottom: `1px solid ${T.borderDim}`, color: T.textMuted, alignItems: 'center' }}>
                  <span>{a.execution_order}</span>
                  <span style={{ color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.agent_name}</span>
                  <span style={{ color: a.status === 'COMPLETED' ? T.green : a.status === 'FAILED' ? T.red : T.amber }}>{stateIcon(a.status)} {a.status}</span>
                  <span>{fmtDate(a.started_at)}</span>
                  <span>{fmtDur(a.duration_ms)}</span>
                  <span style={{ color: T.green }}>{conf(a.result?.confidence_score, settings.confidenceMode)}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.result?.summary || '—'}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {visibleAgents.map(a => <AgentCard key={a.agent_type} agent={a} settings={settings} lang={lang} />)}
            </div>
          )}
        </div>

        {/* Col 3: SSE event log */}
        <div style={{ borderLeft: `1px solid ${T.border}`, display: 'flex', flexDirection: 'column', background: '#06090E', overflow: 'hidden' }}>
          {/* Log header */}
          <div style={{ padding: '10px 12px', borderBottom: `1px solid ${T.border}`, display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, color: T.textMuted }}>
                <Terminal size={13} style={{ color: T.blue }} />
                <span style={{ fontWeight: 700, color: T.textMuted }}>REAL-TIME EXECUTION LOG STREAM</span>
              </div>
              <span style={{ fontSize: 9, color: T.textDim }}>STDOUT / WORM ENCLAVE</span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search…"
                style={{ flex: 1, padding: '4px 8px', background: T.bgPanel, border: `1px solid ${T.border}`, borderRadius: 4, color: T.textMuted, fontSize: 10, fontFamily: 'monospace', outline: 'none' }}
              />
              <button onClick={() => setAutoScroll(v => !v)} style={{ padding: '4px 8px', borderRadius: 4, border: `1px solid ${T.border}`, background: T.bgPanel, color: autoScroll ? T.green : T.textDim, cursor: 'pointer', fontSize: 9, fontFamily: 'monospace' }}>
                {autoScroll ? '⏸' : '▶'}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <select value={eventFilter} onChange={e => setEventFilter(e.target.value)} style={{ flex: 1, background: T.bgPanel, border: `1px solid ${T.border}`, color: T.textMuted, borderRadius: 4, padding: '3px 6px', fontSize: 9, fontFamily: 'monospace' }}>
                <option value="ALL">All types</option>
                <option value="AGENT">Agent</option>
                <option value="STATE">State</option>
                <option value="ERROR">Error</option>
                <option value="AUDIT">Audit</option>
              </select>
              <select value={agentFilter} onChange={e => setAgentFilter(e.target.value)} style={{ flex: 1, background: T.bgPanel, border: `1px solid ${T.border}`, color: T.textMuted, borderRadius: 4, padding: '3px 6px', fontSize: 9, fontFamily: 'monospace' }}>
                <option value="">All agents</option>
                {snapshot.agents.map(a => <option key={a.agent_type} value={a.agent_type}>{a.agent_name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: T.textDim }}>
              <span>{auditLog.length} events</span>
              <span>Updated {lastUpdated ? lastUpdated.toISOString().slice(11, 23) : '—'}</span>
              <button onClick={() => setEvents([])} style={{ border: 'none', background: 'none', color: T.textDim, cursor: 'pointer', fontFamily: 'monospace', fontSize: 9 }}>Clear</button>
            </div>
          </div>

          {/* Log lines */}
          <div ref={logRef} style={{ flex: 1, overflowY: 'auto', padding: '8px 10px' }}>
            {auditLog.slice(-500).map((ev, i) => <LogLine key={ev.id || i} event={ev} index={i} />)}
            {auditLog.length === 0 && (
              <div style={{ color: T.textDim, textAlign: 'center', paddingTop: 32, fontSize: 11 }}>
                {conn === 'live' ? (lang === 'ar' ? 'في انتظار الأحداث…' : 'Waiting for events…') : (lang === 'ar' ? 'لا توجد أحداث مسجلة' : 'No events recorded')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
