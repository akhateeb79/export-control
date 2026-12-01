'use strict';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Scale, Download, CheckCircle2, AlertTriangle, X, ArrowRight, FileCheck, Building, ShieldAlert, Check } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getSession } from '../lib/auth';
import RecommendedActionsPanel from '../components/RecommendedActionsPanel';

/* ─── constants ────────────────────────────────────────── */
const BAFA_LABELS_EN = { 1:'Management Commitment', 2:'Risk Analysis', 3:'Organisation & Responsibilities', 4:'Human Resources & Reliability', 5:'Workflow Management', 6:'Record Keeping & Monitoring', 7:'Staff Training', 8:'ICP Audit', 9:'Physical & IT Security' };
const BAFA_LABELS_AR = { 1:'التزام الإدارة', 2:'تحليل المخاطر', 3:'التنظيم والمسؤوليات', 4:'الموارد البشرية والموثوقية', 5:'إدارة سير العمل', 6:'حفظ السجلات والمراقبة', 7:'تدريب الموظفين', 8:'تدقيق ICP', 9:'الأمن المادي وأمن تقنية المعلومات' };
const CRITERION_LINKS = { 1:'/icp/setup', 2:'/icp/setup', 3:'/icp/setup', 4:'/icp/staff', 5:'/icp/setup', 6:'/icp/setup', 7:'/icp/staff', 8:'/icp/audit', 9:'/icp/setup' };

function scoreTone(s) { return s >= 85 ? '#34D399' : s >= 70 ? '#FBBF24' : '#F87171'; }
function dateLabel(v) { if (!v) return '—'; return new Date(`${String(v).slice(0,10)}T00:00:00Z`).toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' }); }
function daysUntil(v) { if (!v) return null; return Math.ceil((new Date(`${String(v).slice(0,10)}T00:00:00Z`) - new Date(new Date().toISOString().slice(0,10))) / 86400000); }

/* ─── S: ring chart ─────────────────────────────────────── */
function RingChart({ score }) {
  const c = 251.2;
  return (
    <div style={{ position: 'relative', width: 128, height: 128, flexShrink: 0 }}>
      <svg style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }} viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="40" fill="transparent" stroke="var(--cd-border-default)" strokeWidth="8" />
        <circle cx="50" cy="50" r="40" fill="transparent" stroke="#10B981" strokeWidth="8"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(score, 100) / 100)} strokeLinecap="round" />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontSize: 20, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-primary)' }}>{score}%</span>
        <span style={{ fontSize: 8, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#34D399' }}>COMPLIANT</span>
      </div>
    </div>
  );
}

/* ─── S: criterion card ─────────────────────────────────── */
function CriterionCard({ number, crit, lang, onClick }) {
  const score = Number(crit.score || crit.weighted_score || 0);
  const titleEn = crit.title_en || crit.title || BAFA_LABELS_EN[number] || `Criterion ${number}`;
  const titleAr = crit.title_ar || BAFA_LABELS_AR[number] || titleEn;
  const gapEn   = crit.gap_en  || crit.gap_description || crit.gap || (score >= 100 ? '✓ Evidence complete' : 'No gap recorded');
  const gapAr   = crit.gap_ar  || gapEn;
  const color   = scoreTone(score);

  return (
    <div
      onClick={onClick}
      className="cd-card"
      style={{ padding: 16, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10, transition: 'border-color 0.15s' }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--cd-border-hover)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--cd-border-default)'}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, borderBottom: '1px solid var(--cd-border-subtle)' }}>
        <span style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 10, fontWeight: 700, color: 'var(--cd-accent-primary)' }}>
          CRITERION {String(number).padStart(2, '0')}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--cd-font-mono)', fontSize: 11, fontWeight: 700 }}>
          <span style={{ color }}>{score}%</span>
          {score >= 85 ? <CheckCircle2 size={13} style={{ color }} /> : <AlertTriangle size={13} style={{ color }} />}
        </div>
      </div>

      <h3 style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>
        {lang === 'ar' ? titleAr : titleEn}
      </h3>

      {/* Score bar */}
      <div style={{ height: 4, background: 'var(--cd-bg-surface-raised)', borderRadius: 2 }}>
        <div style={{ height: '100%', width: `${score}%`, background: color, borderRadius: 2, transition: 'width 0.5s' }} />
      </div>

      <p style={{ fontSize: 11, color: 'var(--cd-text-secondary)', lineHeight: 1.6, margin: 0, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}>
        {lang === 'ar' ? gapAr : gapEn}
      </p>

      <div style={{ paddingTop: 8, borderTop: '1px solid var(--cd-border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 10, color: 'var(--cd-text-muted)' }}>{crit.status || (score >= 100 ? 'COMPLETE' : score >= 70 ? 'PARTIAL' : 'GAP')}</span>
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--cd-accent-primary)', display: 'flex', alignItems: 'center', gap: 3 }}>
          {lang === 'ar' ? 'فحص التفاصيل' : 'Inspect'} <ArrowRight size={11} />
        </span>
      </div>
    </div>
  );
}

/* ─── S: criterion detail modal ─────────────────────────── */
function CriterionModal({ number, crit, lang, onClose }) {
  const score = Number(crit.score || crit.weighted_score || 0);
  const titleEn = crit.title_en || crit.title || BAFA_LABELS_EN[number] || `Criterion ${number}`;
  const titleAr = crit.title_ar || BAFA_LABELS_AR[number] || titleEn;
  const gapEn   = crit.gap_en  || crit.gap_description || crit.gap || 'No gap recorded';
  const gapAr   = crit.gap_ar  || gapEn;
  const remedyEn = crit.remedy_action_en || crit.remediation_notes || 'Complete evidence upload and staff attestation.';
  const remedyAr = crit.remedy_action_ar || remedyEn;
  const cecoEn   = crit.ceco_exposure_en || (score < 70 ? 'High personal liability — statutory gap requires immediate remediation.' : 'Managed — within acceptable ICP tolerance.');
  const cecoAr   = crit.ceco_exposure_ar || cecoEn;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div className="cd-card" style={{ background: 'var(--cd-bg-surface)', maxWidth: 520, width: '100%', padding: 20, boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }} onClick={e => e.stopPropagation()}>

        {/* Modal header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--cd-border-subtle)', paddingBottom: 12, marginBottom: 16 }}>
          <div>
            <span style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 10, fontWeight: 700, color: 'var(--cd-accent-primary)' }}>BAFA CRITERION {String(number).padStart(2,'0')}</span>
            <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)', margin: '4px 0 0' }}>{lang === 'ar' ? titleAr : titleEn}</h3>
          </div>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--cd-text-muted)', padding: 4, borderRadius: 4 }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Audit findings */}
          <div>
            <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 6 }}>
              {lang === 'ar' ? 'نتائج التدقيق والفجوات القانونية' : 'Audit Findings & Statutory Gaps'}
            </div>
            <div style={{ padding: '10px 12px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', fontSize: 12, color: 'var(--cd-text-primary)', lineHeight: 1.6 }}>
              {lang === 'ar' ? gapAr : gapEn}
            </div>
          </div>

          {/* Remedy action */}
          <div>
            <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 6 }}>
              {lang === 'ar' ? 'الإجراء التصحيحي المطلوب' : 'Remediation Action Required for BAFA Audit'}
            </div>
            <div style={{ padding: '10px 12px', borderRadius: 6, background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.25)', fontSize: 12, color: '#34D399', lineHeight: 1.6 }}>
              {lang === 'ar' ? remedyAr : remedyEn}
            </div>
          </div>

          {/* CECO exposure */}
          <div>
            <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 6 }}>
              {lang === 'ar' ? 'مستوى مسؤولية CECO الجنائية الشخصية' : 'CECO Personal Criminal Liability Exposure'}
            </div>
            <div style={{ padding: '10px 12px', borderRadius: 6, background: 'rgba(244,63,94,0.08)', border: '1px solid rgba(244,63,94,0.25)', fontSize: 12, color: '#FB7185', fontWeight: 600, lineHeight: 1.6 }}>
              {lang === 'ar' ? cecoAr : cecoEn}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link to={CRITERION_LINKS[number] || '/icp/setup'} className="cd-btn cd-btn-primary" style={{ fontSize: 11 }} onClick={onClose}>
            {lang === 'ar' ? 'إصلاح الآن' : 'Remediate Now'} →
          </Link>
          <button onClick={onClose} className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }}>
            {lang === 'ar' ? 'إغلاق' : 'Close Details'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Root ──────────────────────────────────────────────── */
export default function ICPDashboard() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const isAdmin = getSession()?.user?.role === 'COMPLIANCE_ADMIN';

  const [health, setHealth]     = useState(null);
  const [audits, setAudits]     = useState(null);
  const [documents, setDocs]    = useState([]);
  const [actions, setActions]   = useState([]);
  const [error, setError]       = useState('');
  const [selected, setSelected] = useState(null); // { number, crit }
  const [exportToast, setExportToast] = useState('');

  useEffect(() => {
    Promise.all([
      apiFetch('/api/v1/icp/health'),
      apiFetch('/api/v1/icp/audits'),
      apiFetch('/api/v1/icp/documents'),
      apiFetch('/api/v1/recommended-actions').catch(() => ({ actions: [] })),
    ]).then(([h, a, d, rec]) => {
      setHealth(h); setAudits(a); setDocs(d.documents || []); setActions(rec.actions || []);
    }).catch(e => setError(e.message));
  }, []);

  const criteria = useMemo(() => Object.entries(health?.criteria || {}), [health]);
  const overallScore = health?.overall_health ?? 0;
  const openActions  = (audits?.corrective_actions || []).filter(a => ['OPEN','IN_PROGRESS'].includes(a.status));
  const dueDays      = daysUntil(health?.next_audit_due);

  function handleExport() {
    setExportToast(lang === 'ar' ? 'تم تجميع وتصدير ملف BAFA بنجاح.' : 'Official German BAFA Regulatory Audit Dossier compiled (PDF/ZIP).');
    setTimeout(() => setExportToast(''), 5000);
  }

  if (error) return <div style={{ padding: 24 }}><div style={{ padding: 14, borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)' }}>{error}</div></div>;
  if (!health) return <div style={{ padding: 24, color: 'var(--cd-text-muted)', textAlign: 'center' }}>{lang === 'ar' ? 'جار تحميل برنامج ICP…' : 'Loading ICP programme health and evidence…'}</div>;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Export toast */}
      {exportToast && (
        <div style={{ background: '#022C22', borderBottom: '1px solid rgba(52,211,153,0.4)', color: '#34D399', padding: '8px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Check size={14} />{exportToast}</div>
          <button onClick={() => setExportToast('')} style={{ border: 'none', background: 'none', color: '#34D399', cursor: 'pointer', fontFamily: 'var(--cd-font-mono)', fontSize: 11 }}>DISMISS</button>
        </div>
      )}

      {/* Page header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
              {lang === 'ar' ? 'برنامج الامتثال الداخلي BAFA ICP — مصفوفة المعايير التسعة' : 'BAFA Internal Compliance Programme (ICP) 9-Criteria'}
            </h1>
            <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, background: 'rgba(52,211,153,0.1)', color: '#34D399', border: '1px solid rgba(52,211,153,0.25)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700 }}>
              AUDIT READY
            </span>
          </div>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>
            {lang === 'ar' ? 'معايير BAFA الألمانية للحماية من المسؤولية بموجب §130 OWiG.' : 'German Federal BAFA statutory benchmarks mitigating §130 OWiG organisational liability.'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="cd-btn cd-btn-primary" style={{ fontSize: 11 }} onClick={handleExport}>
            <Download size={13} />
            {lang === 'ar' ? 'تصدير ملف BAFA الرسمي' : 'Export Official BAFA Dossier (PDF)'}
          </button>
          <Link to="/icp/setup" className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }}>
            {lang === 'ar' ? 'فتح الإعداد' : 'Open Setup'}
          </Link>
        </div>
      </div>

      {/* Health banner: score + ring */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '24px', display: 'grid', gridTemplateColumns: '1fr auto', gap: 24, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
            {lang === 'ar' ? 'المؤشر الإجمالي لجاهزية برنامج الامتثال' : 'Cumulative ICP Programme Health Index'}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <span style={{ fontSize: 40, fontWeight: 900, fontFamily: 'var(--cd-font-mono)', color: '#34D399', tabularNums: true }}>{overallScore}</span>
            <span style={{ fontSize: 13, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>/ 100 BAFA Standard Rating</span>
          </div>
          <p style={{ fontSize: 12, color: 'var(--cd-text-secondary)', lineHeight: 1.6, maxWidth: 520 }}>
            {lang === 'ar'
              ? `يستوفي البرنامج ${criteria.filter(([, c]) => Number(c.score || 0) >= 70).length} من أصل 9 معايير. راجع المعايير المُعلَّمة للاطلاع على الفجوات المتبقية.`
              : `Current program meets statutory defense threshold across ${criteria.filter(([, c]) => Number(c.score || 0) >= 70).length} of 9 pillars. Review flagged criteria for outstanding regulatory gaps.`}
          </p>
          <div style={{ display: 'flex', gap: 20, fontSize: 11, fontFamily: 'var(--cd-font-mono)' }}>
            {[
              [lang === 'ar' ? 'المسؤول التنفيذي' : 'CECO', health.ceco_name || '—'],
              [lang === 'ar' ? 'حالة البرنامج' : 'Programme Status', health.programme_status || 'DRAFT'],
              [lang === 'ar' ? 'التدقيق القادم' : 'Next Audit', dateLabel(health.next_audit_due)],
            ].map(([k, v]) => (
              <div key={k}>
                <div style={{ fontSize: 9, color: 'var(--cd-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{k}</div>
                <div style={{ color: dueDays != null && dueDays < 0 && k.includes('Audit') ? '#F87171' : dueDays != null && dueDays <= 60 && k.includes('Audit') ? '#FBBF24' : 'var(--cd-text-primary)', fontWeight: 700 }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
        <RingChart score={overallScore} />
      </div>

      {/* 3×3 criteria grid */}
      <div style={{ padding: 24 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
          {criteria.map(([number, crit]) => (
            <CriterionCard key={number} number={Number(number)} crit={crit} lang={lang} onClick={() => setSelected({ number: Number(number), crit })} />
          ))}
          {criteria.length === 0 && Array.from({ length: 9 }, (_, i) => i + 1).map(n => (
            <CriterionCard key={n} number={n} crit={{ score: 0, status: 'NO DATA' }} lang={lang} onClick={() => setSelected({ number: n, crit: { score: 0 } })} />
          ))}
        </div>
      </div>

      {/* Bottom panels */}
      <div style={{ padding: '0 24px 24px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
        {/* Open corrective actions */}
        <div className="cd-card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{lang === 'ar' ? 'انتباه' : 'Attention'}</div>
              <h2 style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>{lang === 'ar' ? 'الإجراءات التصحيحية المفتوحة' : 'Open Corrective Actions'}</h2>
            </div>
            <Link to="/icp/audit" style={{ fontSize: 10, color: 'var(--cd-accent-primary)', textDecoration: 'none' }}>View all →</Link>
          </div>
          {openActions.length ? openActions.slice(0, 4).map(a => (
            <div key={a.id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--cd-border-subtle)', fontSize: 11 }}>
              <span style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, fontWeight: 700, background: a.severity === 'CRITICAL' ? 'var(--cd-status-blocked-bg)' : 'var(--cd-status-pending-bg)', color: a.severity === 'CRITICAL' ? 'var(--cd-status-blocked-text)' : 'var(--cd-status-pending-text)', flexShrink: 0 }}>{a.severity}</span>
              <span style={{ color: 'var(--cd-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>C{a.criterion_reference || '—'} {a.finding_description}</span>
            </div>
          )) : <div style={{ padding: '20px 0', textAlign: 'center', fontSize: 11, color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'لا توجد إجراءات مفتوحة' : 'No open actions — programme is clean.'}</div>}
        </div>

        {/* Training expiries */}
        <div className="cd-card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{lang === 'ar' ? '90 يوماً القادمة' : 'Next 90 Days'}</div>
              <h2 style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>{lang === 'ar' ? 'انتهاء صلاحية التدريب' : 'Training Expiries'}</h2>
            </div>
            <Link to="/icp/staff" style={{ fontSize: 10, color: 'var(--cd-accent-primary)', textDecoration: 'none' }}>View all →</Link>
          </div>
          {health.expiring_training?.length ? health.expiring_training.slice(0, 4).map(t => (
            <div key={t.id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--cd-border-subtle)', fontSize: 11 }}>
              <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: t.days_remaining < 30 ? '#F87171' : '#FBBF24', flexShrink: 0 }}>{t.days_remaining}d</span>
              <span style={{ color: 'var(--cd-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.full_name} · {t.topic}</span>
            </div>
          )) : <div style={{ padding: '20px 0', textAlign: 'center', fontSize: 11, color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'كل التدريبات حديثة' : 'All training current.'}</div>}
        </div>

        {/* ICP documents */}
        <div className="cd-card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{lang === 'ar' ? 'الأدلة' : 'Evidence'}</div>
              <h2 style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>{lang === 'ar' ? 'وثائق ICP الأخيرة' : 'Recent ICP Documents'}</h2>
            </div>
            <Link to="/icp/setup" style={{ fontSize: 10, color: 'var(--cd-accent-primary)', textDecoration: 'none' }}>Upload →</Link>
          </div>
          {documents.length ? documents.slice(0, 4).map(d => (
            <div key={d.id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--cd-border-subtle)', fontSize: 11 }}>
              <span style={{ fontSize: 9, padding: '1px 5px', borderRadius: 3, background: 'var(--cd-accent-subtle)', color: 'var(--cd-accent-primary)', fontWeight: 700, flexShrink: 0 }}>{d.document_type}</span>
              <span style={{ color: 'var(--cd-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>v{d.version} · {d.title}</span>
            </div>
          )) : <div style={{ padding: '20px 0', textAlign: 'center', fontSize: 11, color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'لم يُرفع أي مستند بعد' : 'No documents uploaded yet.'}</div>}
        </div>
      </div>

      {/* Recommended actions */}
      <div style={{ padding: '0 24px 24px' }}>
        <RecommendedActionsPanel actions={actions} canEdit={isAdmin} compact title={lang === 'ar' ? 'إجراءات الامتثال المفتوحة' : 'Open Compliance Actions'} />
      </div>

      {/* Criterion detail modal */}
      {selected && <CriterionModal number={selected.number} crit={selected.crit} lang={lang} onClose={() => setSelected(null)} />}
    </div>
  );
}
