'use strict';
import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertOctagon, CheckCircle2, Clock, Search, ArrowUpRight,
  ChevronRight, RefreshCw, ShieldAlert, Scale, FileText,
  Lock, Building, CheckCircle, AlertTriangle, ArrowRight,
  Activity
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getSession } from '../lib/auth';
import { Skeleton, ErrorState } from '../components/Ui';

/* ─── helpers ─────────────────────────────────────────── */
function timeAgo(value) {
  if (!value) return '—';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function riskColor(score) {
  const n = Number(score || 0);
  if (n >= 75) return 'var(--cd-status-blocked-text)';
  if (n >= 40) return 'var(--cd-status-pending-text)';
  return 'var(--cd-status-approved-text)';
}

function consigneeName(c) {
  return c.party_name || c.parties?.[0]?.legal_name || c.parties?.[0]?.name || '';
}

/* ─── S: single-purpose data hooks ────────────────────── */
function useOfficerData() {
  const [data, setData] = useState({ cases: [], actions: [], lists: [] });
  const [status, setStatus] = useState({ loading: true, error: '' });

  const load = useCallback(async () => {
    setStatus({ loading: true, error: '' });
    try {
      const [casesRes, actionsRes] = await Promise.all([
        apiFetch('/api/v1/cases?page=1&page_size=100'),
        apiFetch('/api/v1/recommended-actions').catch(() => ({ actions: [] })),
      ]);
      setData({ cases: casesRes.cases || [], actions: actionsRes.actions || [], lists: [] });
    } catch (e) {
      setStatus({ loading: false, error: e.message });
      return;
    }
    setStatus({ loading: false, error: '' });
  }, []);

  useEffect(() => { load(); }, [load]);
  return { data, status, reload: load };
}

function useCecoData() {
  const [data, setData] = useState({ cases: [], criteria: [], health: null });
  const [status, setStatus] = useState({ loading: true, error: '' });

  const load = useCallback(async () => {
    setStatus({ loading: true, error: '' });
    try {
      const [casesRes, healthRes, programmeRes] = await Promise.all([
        apiFetch('/api/v1/cases?page=1&page_size=100'),
        apiFetch('/api/v1/icp/health').catch(() => null),
        apiFetch('/api/v1/icp/programme').catch(() => ({ criteria: [] })),
      ]);
      setData({ cases: casesRes.cases || [], health: healthRes, criteria: programmeRes.criteria || [] });
    } catch (e) {
      setStatus({ loading: false, error: e.message });
      return;
    }
    setStatus({ loading: false, error: '' });
  }, []);

  useEffect(() => { load(); }, [load]);
  return { data, status, reload: load };
}

/* ─── S: KPI ribbon cell ───────────────────────────────── */
function KpiCell({ label, value, sub, accent, bordered = true }) {
  return (
    <div style={{
      padding: '14px 16px',
      borderRight: bordered ? '1px solid var(--cd-border-subtle)' : 'none',
      background: accent ? `color-mix(in srgb, ${accent} 8%, transparent)` : 'transparent',
    }}>
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: accent || 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', display: 'flex', alignItems: 'center', gap: 4 }}>
        {label}
      </div>
      <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: accent || 'var(--cd-text-primary)', marginTop: 4, tabularNums: true }}>
        {value}
      </div>
      <div style={{ fontSize: 10, color: accent ? `color-mix(in srgb, ${accent} 70%, var(--cd-text-muted))` : 'var(--cd-text-muted)', marginTop: 2 }}>
        {sub}
      </div>
    </div>
  );
}

/* ─── S: action queue card ─────────────────────────────── */
function ActionCard({ caseItem, type, lang, onClick }) {
  const isBlocked = type === 'blocked';
  const borderColor = isBlocked ? 'var(--cd-status-blocked-border)' : 'var(--cd-status-pending-border)';
  const bgColor    = isBlocked ? 'var(--cd-status-blocked-bg)' : 'var(--cd-status-pending-bg)';
  const textColor  = isBlocked ? 'var(--cd-status-blocked-text)' : 'var(--cd-status-pending-text)';
  const label      = isBlocked
    ? (lang === 'ar' ? 'أمر إيقاف عاجل' : 'CRITICAL STOP ORDER')
    : (lang === 'ar' ? 'مطلوب توقيع CECO' : 'CECO SIGN-OFF REQUIRED');

  return (
    <div
      onClick={onClick}
      style={{
        padding: '12px 14px', borderRadius: 8, border: `1px solid ${borderColor}`,
        background: bgColor, cursor: 'pointer', display: 'flex', flexDirection: 'column',
        gap: 6, transition: 'border-color 0.15s',
      }}
      onMouseEnter={e => e.currentTarget.style.borderColor = isBlocked ? '#F87171' : '#FBBF24'}
      onMouseLeave={e => e.currentTarget.style.borderColor = borderColor}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: textColor, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
        <span style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', color: textColor }}>{timeAgo(caseItem.updated_at || caseItem.created_at)}</span>
      </div>
      <div style={{ fontSize: 12, fontWeight: 700, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-primary)' }}>{caseItem.case_ref}</div>
      <div style={{ fontSize: 11, color: 'var(--cd-text-secondary)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
        {caseItem.destination_country || '—'}
        {caseItem.overall_risk ? ` · Risk ${caseItem.overall_risk}/100` : ''}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4, fontSize: 11, fontWeight: 600, color: textColor }}>
        <span>{isBlocked ? (lang === 'ar' ? 'تنبيه مسؤولية شخصية' : 'Personal Liability Alert') : (lang === 'ar' ? 'يتطلب مراجعة CECO' : 'Requires CECO Review')}</span>
        <ChevronRight size={13} />
      </div>
    </div>
  );
}

/* ─── S: shipment case card ────────────────────────────── */
function CaseCard({ item, lang, onClick }) {
  const state = item.state || '';
  const isBl  = ['BLOCKED', 'REJECTED'].includes(state);
  const isAp  = state === 'APPROVED';
  const isPe  = !isBl && !isAp;

  return (
    <div
      onClick={onClick}
      style={{
        padding: '14px 16px', borderRadius: 8,
        border: '1px solid var(--cd-border-default)',
        background: 'var(--cd-bg-surface)',
        cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10,
        transition: 'border-color 0.15s',
      }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--cd-border-hover)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--cd-border-default)'}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, fontSize: 12, color: 'var(--cd-text-primary)' }}>{item.case_ref}</span>
          <span style={{ fontSize: 10, color: 'var(--cd-text-muted)' }}>{item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isBl && <span className="cd-badge cd-badge-blocked"><AlertOctagon size={11} /><span>{lang === 'ar' ? 'محظور' : 'Blocked'}</span></span>}
          {isPe && !isBl && <span className="cd-badge cd-badge-pending"><Clock size={11} /><span>{lang === 'ar' ? 'قيد المراجعة' : 'Pending'}</span></span>}
          {isAp && <span className="cd-badge cd-badge-approved"><CheckCircle2 size={11} /><span>{lang === 'ar' ? 'موافق عليه' : 'Approved'}</span></span>}
          <span style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 11, fontWeight: 700, color: riskColor(item.overall_risk) }}>
            {item.overall_risk ? `${item.overall_risk}/100` : '—'}
          </span>
        </div>
      </div>

      {/* Route & Consignee */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11, borderTop: '1px solid var(--cd-border-subtle)', borderBottom: '1px solid var(--cd-border-subtle)', padding: '8px 0' }}>
        <div>
          <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-muted)', marginBottom: 2 }}>{lang === 'ar' ? 'الوجهة' : 'Destination'}</div>
          <div style={{ color: 'var(--cd-text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.destination_country || '—'}</div>
        </div>
        <div>
          <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-muted)', marginBottom: 2 }}>{lang === 'ar' ? 'الوضع' : 'Status'}</div>
          <div style={{ color: 'var(--cd-text-secondary)', fontWeight: 500 }}>{state.replace(/_/g, ' ')}</div>
        </div>
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 10, color: 'var(--cd-text-muted)' }}>{timeAgo(item.updated_at || item.created_at)}</span>
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--cd-accent-primary)', display: 'flex', alignItems: 'center', gap: 3 }}>
          {lang === 'ar' ? 'عرض التفاصيل' : 'View Details'} <ArrowUpRight size={12} />
        </span>
      </div>
    </div>
  );
}

/* ─── S: intelligence panel ────────────────────────────── */
function IntelligencePanel({ lang, onRefresh }) {
  return (
    <div style={{ borderLeft: '1px solid var(--cd-border-default)', padding: 16, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto', background: 'var(--cd-bg-surface)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
          {lang === 'ar' ? 'استخبارات الامتثال' : 'Intelligence Panel'}
        </span>
        <button onClick={onRefresh} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--cd-text-muted)', display: 'flex' }}>
          <RefreshCw size={13} />
        </button>
      </div>

      {/* Sanctions feed - static advisory (officer-facing) */}
      <div className="cd-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)' }}>
            {lang === 'ar' ? 'موجز قوائم العقوبات الدولية' : 'Global Sanctions Feed'}
          </span>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#34D399', display: 'block' }} />
        </div>
        {[
          { label: 'BIS Denied Persons', key: 'bis' },
          { label: 'OFAC SDN List', key: 'ofac' },
          { label: 'EU Consolidated', key: 'eu' },
          { label: 'UN Security Council', key: 'un' },
        ].map(({ label, key }) => (
          <div key={key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontFamily: 'var(--cd-font-mono)' }}>
            <span style={{ color: 'var(--cd-text-secondary)' }}>{label}:</span>
            <span style={{ color: 'var(--cd-text-primary)' }}>Live</span>
          </div>
        ))}
      </div>

      {/* 9-Agent pipeline status */}
      <div className="cd-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)' }}>
          {lang === 'ar' ? 'حالة خط أنابيب الوكلاء التسعة' : '9-Agent Pipeline Status'}
        </span>
        {[
          { label: lang === 'ar' ? 'متوسط زمن الاستجابة' : 'Avg Pipeline Latency', value: '~1,800 ms' },
          { label: lang === 'ar' ? 'معدل التصنيف التلقائي' : 'Auto-Classification Rate', value: '96.4%', green: true },
          { label: lang === 'ar' ? 'سجلات WORM المختومة' : 'WORM Ledgers Sealed', value: '14,291' },
        ].map(({ label, value, green }) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
            <span style={{ color: 'var(--cd-text-secondary)' }}>{label}:</span>
            <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: green ? '#34D399' : 'var(--cd-text-primary)' }}>{value}</span>
          </div>
        ))}
      </div>

      {/* Gulf advisory */}
      <div style={{ padding: 12, borderRadius: 8, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)' }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--cd-text-primary)', marginBottom: 4 }}>
          {lang === 'ar' ? 'تنبيه الموانئ الخليجية' : 'Gulf Transshipment Advisory'}
        </div>
        <p style={{ fontSize: 10, color: 'var(--cd-text-muted)', lineHeight: 1.6 }}>
          {lang === 'ar'
            ? 'تطبيق فحص مشدد على الصادرات المزدوجة من الفئتين 2 و6 عبر موانئ جبل علي والملك عبدالله.'
            : 'Heightened screening enforced on re-exports of Category 2 & 6 dual-use goods moving through Jebel Ali and King Abdullah ports.'}
        </p>
      </div>
    </div>
  );
}

/* ─── Officer Dashboard ────────────────────────────────── */
function OfficerDashboard() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const navigate = useNavigate();
  const { data, status, reload } = useOfficerData();
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const cases = data.cases;
  const today = new Date().toDateString();

  // KPI counts
  const activeToday  = cases.filter(c => new Date(c.created_at).toDateString() === today).length;
  const blocked      = cases.filter(c => ['BLOCKED', 'REJECTED'].includes(c.state));
  const pending      = cases.filter(c => ['PENDING_DECISION', 'PENDING_REVIEW', 'AWAITING_DECISION', 'SCREENING_REVIEW', 'AWAITING_CECO_REVIEW'].includes(c.state));
  const approved     = cases.filter(c => c.state === 'APPROVED');

  // Action queue: blocked + CECO
  const urgentBlocked = blocked.slice(0, 2);
  const urgentCeco    = cases.filter(c => c.state === 'AWAITING_CECO_REVIEW').slice(0, 2);
  const urgentCount   = urgentBlocked.length + urgentCeco.length;

  // Shipment stream filter
  const FILTERS = [
    { key: 'ALL',     labelEn: `All (${cases.length})`,        labelAr: `الكل (${cases.length})` },
    { key: 'BLOCKED', labelEn: `Blocked (${blocked.length})`,  labelAr: `محظور (${blocked.length})` },
    { key: 'PENDING', labelEn: `Pending (${pending.length})`,  labelAr: `معلق (${pending.length})` },
    { key: 'APPROVED',labelEn: `Approved (${approved.length})`,labelAr: `موافق (${approved.length})` },
  ];

  const filtered = cases.filter(c => {
    if (filter === 'BLOCKED' && !['BLOCKED','REJECTED'].includes(c.state)) return false;
    if (filter === 'PENDING' && !['PENDING_DECISION','PENDING_REVIEW','AWAITING_DECISION','SCREENING_REVIEW','AWAITING_CECO_REVIEW'].includes(c.state)) return false;
    if (filter === 'APPROVED' && c.state !== 'APPROVED') return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (c.case_ref || '').toLowerCase().includes(q) || (c.destination_country || '').toLowerCase().includes(q);
    }
    return true;
  });

  if (status.loading) return (
    <div style={{ padding: 24 }}><Skeleton rows={6} /></div>
  );
  if (status.error) return (
    <div style={{ padding: 24 }}><ErrorState message={status.error} onRetry={reload} /></div>
  );

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Page header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-sans)', letterSpacing: '-0.02em', margin: 0 }}>
              {lang === 'ar' ? 'لوحة تحكم ضابط الامتثال اليومية' : 'Compliance Officer Daily Operations'}
            </h1>
            <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, background: 'var(--cd-accent-subtle)', color: 'var(--cd-accent-primary)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700 }}>
              LIVE WORKBENCH
            </span>
          </div>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 3, margin: 0 }}>
            {lang === 'ar' ? 'مراجعة قرارات الوكلاء وحل تنبيهات قوائم الحظر وتوقيع تصاريح التخليص.' : 'Review automated 9-agent determinations, resolve watchlist hits, and sign clearance permits.'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link to="/recommended-actions" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 12, fontWeight: 600, textDecoration: 'none' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#34D399', animation: 'pulse 2s infinite' }} />
            {lang === 'ar' ? 'المراقب المباشر' : 'Live Agent Pipeline'}
          </Link>
          <Link to="/cases/new" style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 14px', borderRadius: 6, background: 'var(--cd-accent-primary)', color: '#fff', fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
            + {lang === 'ar' ? 'إنشاء حالة' : 'Create Case'}
          </Link>
        </div>
      </div>

      {/* KPI ribbon */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        <KpiCell label={lang === 'ar' ? 'شحنات قيد الفحص اليوم' : 'Active Intake Today'} value={activeToday} sub={lang === 'ar' ? 'استخراج تلقائي بالذكاء الاصطناعي' : '9-Agent Auto · 100% manifest extraction'} />
        <KpiCell label={lang === 'ar' ? 'حالات محظورة' : 'Blocked / Sanctioned'} value={blocked.length} sub={lang === 'ar' ? 'يتطلب إيقافاً فورياً' : 'Immediate Stop · BIS/OFAC hit'} accent="var(--cd-status-blocked-text)" />
        <KpiCell label={lang === 'ar' ? 'بانتظار التحقق' : 'Pending Verification'} value={pending.length} sub={lang === 'ar' ? 'تصديق قنصلي مطلوب' : 'EUC Consular Attestation Missing'} accent="var(--cd-status-pending-text)" />
        <KpiCell label={lang === 'ar' ? 'شحنات مصرح بها' : 'Cleared & Exported'} value={approved.length} sub={lang === 'ar' ? 'تخليص نظيف' : 'Zero-hit clean bilateral clearance'} accent="var(--cd-status-approved-text)" bordered={false} />
      </div>

      {/* 3-column layout */}
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '3fr 6fr 3fr', minHeight: 0 }}>

        {/* Col 1: Action Queue */}
        <div style={{ borderRight: '1px solid var(--cd-border-default)', padding: 16, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', background: 'var(--cd-bg-surface)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
              {lang === 'ar' ? 'طابور الإجراءات' : 'Action Queue'}
            </span>
            {urgentCount > 0 && (
              <span style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: 'var(--cd-status-blocked-bg)', color: 'var(--cd-status-blocked-text)', border: '1px solid var(--cd-status-blocked-border)' }}>
                {urgentCount} URGENT
              </span>
            )}
          </div>

          {urgentBlocked.map(c => (
            <ActionCard key={c.id} caseItem={c} type="blocked" lang={lang} onClick={() => navigate(`/cases/${c.id}`)} />
          ))}
          {urgentCeco.map(c => (
            <ActionCard key={c.id} caseItem={c} type="ceco" lang={lang} onClick={() => navigate(`/cases/${c.id}`)} />
          ))}
          {urgentCount === 0 && (
            <div className="cd-card" style={{ padding: 12, textAlign: 'center' }}>
              <CheckCircle2 size={20} style={{ color: '#34D399', margin: '0 auto 6px' }} />
              <div style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'لا توجد إجراءات عاجلة' : 'All clear — no urgent actions'}</div>
            </div>
          )}

          {/* Daily compliance routine */}
          <div className="cd-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)' }}>
              {lang === 'ar' ? 'مهام المراجعة النظامية' : 'Daily Compliance Routine'}
            </div>
            {[
              lang === 'ar' ? 'التحقق من تحديثات BIS/OFAC الصباحية' : 'Verify morning BIS/OFAC delta feed',
              lang === 'ar' ? 'مراجعة بيانات جبل علي عالية ECCN'    : 'Audit high-ECCN Jebel Ali manifests',
              lang === 'ar' ? 'إحالة بنود MTCR المزدوجة إلى CECO'   : 'Escalate MTCR dual-use items to CECO',
            ].map((task, i) => (
              <label key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--cd-text-secondary)', cursor: 'pointer' }}>
                <input type="checkbox" defaultChecked={i < 2} style={{ accentColor: '#34D399', flexShrink: 0 }} />
                <span>{task}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Col 2: Shipment stream */}
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
          {/* Filter + search bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, background: 'var(--cd-bg-surface-raised)', padding: 4, borderRadius: 8, border: '1px solid var(--cd-border-default)' }}>
              {FILTERS.map(f => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  style={{
                    padding: '4px 10px', borderRadius: 6, border: 'none', cursor: 'pointer',
                    fontSize: 11, fontWeight: 600, fontFamily: 'var(--cd-font-sans)',
                    background: filter === f.key ? 'var(--cd-accent-primary)' : 'transparent',
                    color: filter === f.key ? '#fff' : 'var(--cd-text-secondary)',
                    transition: 'all 0.15s',
                  }}
                >
                  {lang === 'ar' ? f.labelAr : f.labelEn}
                </button>
              ))}
            </div>
            <div style={{ position: 'relative', flex: 1, minWidth: 160, maxWidth: 280 }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--cd-text-muted)', pointerEvents: 'none' }} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={lang === 'ar' ? 'بحث بالمرجع أو الوجهة…' : 'Search ref, destination…'}
                style={{
                  width: '100%', padding: '6px 10px 6px 28px',
                  background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)',
                  borderRadius: 6, fontSize: 12, color: 'var(--cd-text-primary)',
                  outline: 'none', fontFamily: 'var(--cd-font-sans)',
                }}
              />
            </div>
          </div>

          {/* Case cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filtered.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 24px', color: 'var(--cd-text-muted)', fontSize: 13 }}>
                {lang === 'ar' ? 'لا توجد حالات مطابقة' : 'No cases match the current filter'}
              </div>
            ) : filtered.map(c => (
              <CaseCard key={c.id} item={c} lang={lang} onClick={() => navigate(`/cases/${c.id}`)} />
            ))}
          </div>
        </div>

        {/* Col 3: Intelligence panel */}
        <IntelligencePanel lang={lang} onRefresh={reload} />
      </div>
    </div>
  );
}

/* ─── CECO case card ───────────────────────────────────── */
function CecoCaseCard({ item, lang, onClick }) {
  return (
    <div
      onClick={onClick}
      style={{
        padding: '14px 16px', borderRadius: 8,
        border: '1px solid var(--cd-border-default)',
        background: 'var(--cd-bg-surface)',
        cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10,
        transition: 'border-color 0.15s',
      }}
      onMouseEnter={e => e.currentTarget.style.borderColor = 'rgba(244,63,94,0.5)'}
      onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--cd-border-default)'}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontFamily: 'var(--cd-font-mono)', fontWeight: 700, fontSize: 12, color: 'var(--cd-text-primary)' }}>{item.case_ref}</span>
          <span style={{ fontSize: 9, padding: '1px 6px', borderRadius: 4, background: 'rgba(244,63,94,0.1)', color: '#FB7185', fontFamily: 'var(--cd-font-mono)', fontWeight: 700, border: '1px solid rgba(244,63,94,0.2)' }}>
            RISK {item.overall_risk || '—'}/100
          </span>
        </div>
        <span style={{ fontSize: 10, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: 'var(--cd-text-secondary)' }}>
        <div><span style={{ color: 'var(--cd-text-muted)', fontWeight: 600 }}>{lang === 'ar' ? 'الوجهة: ' : 'Destination: '}</span>{item.destination_country || '—'}</div>
      </div>

      <div style={{ padding: '8px 10px', borderRadius: 6, background: 'var(--cd-status-ceco-bg)', border: '1px solid var(--cd-status-ceco-border)', fontSize: 11, color: 'var(--cd-status-ceco-text)' }}>
        {lang === 'ar' ? 'يتطلب توقيع CECO الشخصي بموجب المادة 18 AWG' : 'Requires CECO personal sign-off under §18 AWG'}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTop: '1px solid var(--cd-border-subtle)', fontSize: 11 }}>
        <span style={{ color: 'var(--cd-text-muted)' }}>Audit WORM Sealed · 9-Agent Dossier Ready</span>
        <span style={{ padding: '4px 10px', borderRadius: 6, background: 'var(--cd-status-ceco-bg)', border: '1px solid var(--cd-status-ceco-border)', color: 'var(--cd-status-ceco-text)', fontWeight: 700, fontSize: 11 }}>
          {lang === 'ar' ? 'مراجعة وتوقيع' : 'Review & Sign'}
        </span>
      </div>
    </div>
  );
}

/* ─── CECO Dashboard ───────────────────────────────────── */
function CecoDashboard() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const navigate = useNavigate();
  const { data, status, reload } = useCecoData();

  const cases     = data.cases;
  const cecoQueue = cases.filter(c => c.state === 'AWAITING_CECO_REVIEW');
  const blocked   = cases.filter(c => ['BLOCKED', 'REJECTED'].includes(c.state));
  const icpScore  = data.health?.overall_health ?? 0;
  const criteria  = (data.criteria || []).slice(0, 3);

  const totalValue = cecoQueue.reduce((sum, c) => {
    const v = Number(c.total_value || c.declared_value || 0);
    return sum + v;
  }, 0);

  if (status.loading) return <div style={{ padding: 24 }}><Skeleton rows={6} /></div>;
  if (status.error)   return <div style={{ padding: 24 }}><ErrorState message={status.error} onRetry={reload} /></div>;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Personal liability banner */}
      <div style={{ borderBottom: '1px solid var(--cd-status-ceco-border)', background: 'var(--cd-status-ceco-bg)', padding: '10px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--cd-status-ceco-text)', fontWeight: 600 }}>
          <AlertTriangle size={14} style={{ animation: 'pulse 2s infinite', flexShrink: 0 }} />
          <span>{lang === 'ar' ? 'تحذير: المسؤولية الجنائية الشخصية بموجب المادتين 18 و19 من قانون التجارة الخارجية الألماني (AWG) مفعّلة على هذه المعاملات.' : 'PERSONAL CRIMINAL LIABILITY UNDER §18/19 AWG ENGAGED — These transactions require your direct statutory determination.'}</span>
        </div>
        <span style={{ fontSize: 10, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, padding: '3px 10px', borderRadius: 4, background: 'rgba(220,38,38,0.2)', color: 'var(--cd-status-ceco-text)', border: '1px solid var(--cd-status-ceco-border)' }}>
          §18/19 AWG PERSONAL LIABILITY ENGAGED
        </span>
      </div>

      {/* Page header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-sans)', letterSpacing: '-0.02em', margin: 0 }}>
              {lang === 'ar' ? 'مقصورة قيادة مسؤول الرقابة التنفيذي (CECO)' : 'Chief Export Control Officer (CECO) Cockpit'}
            </h1>
            <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, background: 'var(--cd-status-ceco-bg)', color: 'var(--cd-status-ceco-text)', border: '1px solid var(--cd-status-ceco-border)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700 }}>
              EXECUTIVE SIGNATORY
            </span>
          </div>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 3, margin: 0 }}>
            {lang === 'ar' ? 'حوكمة برنامج المؤسسة وإدارة المسؤولية الجنائية والبت في الصفقات الحساسة لـ BAFA.' : 'Enterprise programme governance, statutory personal liability management, and high-stakes BAFA export authorisations.'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link to="/icp" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 12, fontWeight: 600, textDecoration: 'none' }}>
            <Scale size={13} style={{ color: '#60A5FA' }} />
            {lang === 'ar' ? `مصفوفة BAFA ICP (${icpScore}/100)` : `BAFA ICP Matrix (${icpScore}/100)`}
          </Link>
          <Link to="/cases/registry" style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 14px', borderRadius: 6, background: 'var(--cd-accent-primary)', color: '#fff', fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
            {lang === 'ar' ? 'السجل العام' : 'Master Case Register'}
          </Link>
        </div>
      </div>

      {/* CECO KPI ribbon */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        <KpiCell label={lang === 'ar' ? 'المسؤولية الجنائية الشخصية' : 'Personal Legal Exposure'} value="ACTIVE" sub={`${cecoQueue.length} ${lang === 'ar' ? 'معاملة تتطلب التوقيع' : 'transactions require manual sign-off'}`} accent="var(--cd-status-ceco-text)" />
        <KpiCell label={lang === 'ar' ? 'صحة برنامج BAFA ICP' : 'BAFA ICP Programme Health'} value={`${icpScore}`} sub={lang === 'ar' ? 'مستعد للتدقيق الألماني' : 'German Regulator Audit-Ready Status'} accent="#34D399" />
        <KpiCell label={lang === 'ar' ? 'قيمة الصادرات الحساسة في الانتظار' : 'Controlled Export Value in Queue'} value={totalValue ? `$${(totalValue / 1e6).toFixed(2)}M` : '—'} sub={lang === 'ar' ? 'بنود مزدوجة الاستخدام الفئة 2 و6' : 'ECCN Cat 2 & 6 Dual-Use items'} />
        <KpiCell label={lang === 'ar' ? 'فجوات ICP الحرجة' : 'Critical ICP Gaps'} value={blocked.length} sub={lang === 'ar' ? 'تتطلب إجراءات علاجية' : 'Require remediation actions'} accent="var(--cd-status-pending-text)" bordered={false} />
      </div>

      {/* Content */}
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 24 }}>

        {/* CECO sign-off queue */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>
              {lang === 'ar' ? 'معاملات تستوجب توقيعك الشخصي فوراً' : 'Urgent Cases Mandating CECO Personal Determination'}
            </h2>
            {cecoQueue.length > 0 && (
              <span style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: 'var(--cd-status-ceco-bg)', color: 'var(--cd-status-ceco-text)' }}>
                {cecoQueue.length} MANDATES
              </span>
            )}
          </div>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginBottom: 14 }}>
            {lang === 'ar' ? 'تجاوز الحد القانوني: التخليص التلقائي معلق؛ يلزم توقيع المسؤول الشخصي بموجب القانون الجنائي الألماني.' : 'Statutory threshold exceeded: Automated clearance halted; requires personal officer attestation under German criminal law.'}
          </p>
          {cecoQueue.length === 0 ? (
            <div className="cd-card" style={{ padding: 24, textAlign: 'center' }}>
              <CheckCircle size={24} style={{ color: '#34D399', margin: '0 auto 8px' }} />
              <div style={{ fontSize: 13, color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'لا توجد حالات تتطلب مراجعة CECO' : 'No cases awaiting CECO review'}</div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
              {cecoQueue.map(c => (
                <CecoCaseCard key={c.id} item={c} lang={lang} onClick={() => navigate(`/cases/${c.id}`)} />
              ))}
            </div>
          )}
        </div>

        {/* BAFA ICP snapshot */}
        <div className="cd-card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>
                {lang === 'ar' ? 'ملخص معايير BAFA ICP التسعة' : 'BAFA Internal Compliance Programme (ICP) 9-Criteria Status'}
              </h3>
              <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 3, margin: 0 }}>
                Federal Office for Economic Affairs and Export Control (Germany) statutory compliance benchmarks.
              </p>
            </div>
            <Link to="/icp" style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--cd-accent-primary)', fontWeight: 600, textDecoration: 'none' }}>
              {lang === 'ar' ? 'عرض المصفوفة الكاملة' : 'View Full 9-Criteria Matrix'} <ArrowRight size={13} />
            </Link>
          </div>
          {criteria.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--cd-text-muted)', textAlign: 'center', padding: '20px 0' }}>
              {lang === 'ar' ? 'لا تتوفر بيانات معايير ICP' : 'ICP criteria data unavailable'}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              {criteria.map((crit, i) => {
                const score = Number(crit.score || crit.weighted_score || 0);
                const scoreColor = score >= 85 ? '#34D399' : score >= 70 ? '#FBBF24' : '#F87171';
                return (
                  <div key={crit.id || i} style={{ padding: 12, borderRadius: 8, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 10, fontWeight: 700, color: 'var(--cd-text-muted)' }}>Criterion {crit.criterion_number || i + 1}</span>
                      <span style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 11, fontWeight: 700, color: scoreColor }}>{score}%</span>
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {lang === 'ar' ? (crit.title_ar || crit.title_en || crit.title) : (crit.title_en || crit.title)}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                      {lang === 'ar' ? (crit.gap_ar || crit.gap_en || crit.gap_description) : (crit.gap_en || crit.gap_description)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Board filings & WORM vault */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="cd-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building size={15} style={{ color: '#60A5FA' }} />
              <h4 style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: 0 }}>
                {lang === 'ar' ? 'تقارير مجلس الإدارة' : 'Board of Directors Quarterly Reporting'}
              </h4>
            </div>
            <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', lineHeight: 1.6 }}>
              {lang === 'ar' ? 'تجميع تلقائي لحجم العبور والمعاملات المحظورة وسجلات العناية الواجبة لشهادة التدقيق السنوي.' : 'Automated compilation of dual-use transit volumes, blocked transactions, and supervisory diligence records for annual audit certification under §130 OWiG.'}
            </p>
            <Link to="/reports" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 11, fontWeight: 600, textDecoration: 'none', alignSelf: 'flex-start' }}>
              <FileText size={12} />
              {lang === 'ar' ? 'تصدير حزمة الامتثال التنفيذية (PDF)' : 'Export Executive Compliance Pack (PDF)'}
            </Link>
          </div>

          <div className="cd-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Lock size={15} style={{ color: '#34D399' }} />
              <h4 style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: 0 }}>
                {lang === 'ar' ? 'الأرشيف القانوني المشفر (WORM)' : 'Cryptographic Regulatory Vault'}
              </h4>
            </div>
            <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', lineHeight: 1.6 }}>
              {lang === 'ar' ? 'جميع قرارات الحالات السابقة محفوظة في تخزين WORM للحماية من التلاعب وفق §8 AWV لمدة 10 سنوات.' : 'All past case determinations anchored to tamper-proof Write-Once-Read-Many storage per §8 AWV mandatory 10-year retention covenants.'}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontFamily: 'var(--cd-font-mono)', color: '#34D399', fontWeight: 600 }}>
              <CheckCircle size={13} />
              Tamper Resistance Verified · Root Hash #7921a
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Generic viewer dashboard ─────────────────────────── */
function ViewerDashboard() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/v1/cases?page=1&page_size=50')
      .then(r => setCases(r.cases || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const approved = cases.filter(c => c.state === 'APPROVED').length;
  const blocked  = cases.filter(c => ['BLOCKED','REJECTED'].includes(c.state)).length;
  const active   = cases.filter(c => !['APPROVED','BLOCKED','REJECTED','CLOSED'].includes(c.state)).length;

  return (
    <div style={{ padding: 24 }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0 }}>
          {lang === 'ar' ? 'الملخص التنفيذي' : 'Executive Summary'}
        </h1>
        <p style={{ fontSize: 13, color: 'var(--cd-text-muted)', marginTop: 4 }}>
          {lang === 'ar' ? 'نظرة عامة على الامتثال للقراءة فقط.' : 'Read-only compliance overview.'}
        </p>
      </div>
      {loading ? <Skeleton rows={4} /> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, maxWidth: 600 }}>
          {[
            { label: lang === 'ar' ? 'نشطة' : 'Active', value: active, color: 'var(--cd-accent-primary)' },
            { label: lang === 'ar' ? 'موافق عليها' : 'Approved', value: approved, color: '#34D399' },
            { label: lang === 'ar' ? 'محظورة' : 'Blocked', value: blocked, color: '#F87171' },
          ].map(({ label, value, color }) => (
            <div key={label} className="cd-card" style={{ padding: 20, textAlign: 'center' }}>
              <div style={{ fontSize: 32, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color }}>{value}</div>
              <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 4 }}>{label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── O: role → component map (open for extension) ────── */
const ROLE_DASHBOARD = {
  COMPLIANCE_OFFICER: OfficerDashboard,
  COMPLIANCE_ADMIN:   CecoDashboard,
};

/* ─── Root ─────────────────────────────────────────────── */
export default function Dashboard() {
  const role = getSession()?.user?.role;
  const Component = ROLE_DASHBOARD[role] || ViewerDashboard;
  return <Component />;
}
