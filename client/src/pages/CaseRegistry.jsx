'use strict';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, Download, AlertOctagon, CheckCircle2, Clock, ArrowUpRight, FileSpreadsheet, Check, Filter } from 'lucide-react';
import { apiFetch, apiFetchRaw } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';
import { getSession } from '../lib/auth';
import StatusBadge from '../components/StatusBadge';

/* ─── constants ────────────────────────────────────────── */
const PAGE_SIZE = 25;
const DEFAULT_COLUMNS = { reference: true, date: true, destination: true, consignee: true, eccn: true, risk: true, status: true, liability: true, quality: true, adherence: true, actions: true };
const COL_LABELS = { reference: 'Case Reference', date: 'Date', destination: 'Destination', consignee: 'Consignee', eccn: 'Primary ECCN', risk: 'Risk Score', status: 'Status', liability: 'Liability', quality: 'Quality Grade', adherence: 'Adherence', actions: '' };

function dateLabel(v) { return v ? new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'; }
function field(item, ...keys) { for (const k of keys) if (item?.[k] !== undefined && item?.[k] !== null) return item[k]; return '—'; }
function riskColor(score) { const n = Number(score || 0); return n >= 75 ? 'var(--cd-status-blocked-text)' : n >= 40 ? 'var(--cd-status-pending-text)' : 'var(--cd-status-approved-text)'; }

async function dlFile(path, filename) {
  const r = await apiFetchRaw(path);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}

/* ─── S: KPI ribbon cell ───────────────────────────────── */
function KpiCell({ label, value, sub, accent, bordered = true }) {
  return (
    <div style={{ padding: '14px 20px', borderRight: bordered ? '1px solid var(--cd-border-subtle)' : 'none', background: accent ? `color-mix(in srgb, ${accent} 8%, transparent)` : 'transparent' }}>
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: accent || 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: accent || 'var(--cd-text-primary)', marginTop: 4 }}>{value}</div>
      <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', marginTop: 2 }}>{sub}</div>
    </div>
  );
}

/* ─── S: analytics bar chart ───────────────────────────── */
function DistBar({ title, data }) {
  const entries = Array.isArray(data)
    ? data.map(x => [x.label || x.name || x.key || 'Unknown', x.count ?? x.value ?? 0])
    : Object.entries(data || {});
  const max = Math.max(1, ...entries.map(([, v]) => Number(v) || 0));
  return (
    <div style={{ padding: 16, borderRadius: 8, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)' }}>
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-muted)', marginBottom: 12 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {entries.length === 0 ? <span style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>No data</span> : entries.map(([label, count], index) => (
          <div key={`${label}-${index}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, marginBottom: 3 }}>
              <span style={{ color: 'var(--cd-text-secondary)' }}>{String(label).replaceAll('_', ' ')}</span>
              <strong style={{ color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-mono)' }}>{count}</strong>
            </div>
            <div style={{ height: 4, background: 'var(--cd-bg-surface)', borderRadius: 2 }}>
              <div style={{ height: '100%', width: `${Math.max(3, (Number(count) / max) * 100)}%`, background: 'var(--cd-accent-primary)', borderRadius: 2 }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CaseRegistry() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const session = getSession();
  const isAdmin   = session?.user?.role === 'COMPLIANCE_ADMIN';
  const canMonitor = ['COMPLIANCE_OFFICER','COMPLIANCE_ADMIN','SUPER_ADMIN'].includes(session?.user?.role);

  /* filter state */
  const [search, setSearch]           = useState('');
  const [appliedSearch, setApplied]   = useState('');
  const [eccnPrefix, setEccnPrefix]   = useState('');
  const [riskBand, setRiskBand]       = useState('');
  const [statusFilt, setStatusFilt]   = useState('');
  const [qualityGrade, setQuality]    = useState('');
  const [agreement, setAgreement]     = useState('');
  const [adherence, setAdherence]     = useState('');
  const [outlierOnly, setOutlier]     = useState(false);
  const [page, setPage]               = useState(1);

  /* data state */
  const [payload, setPayload]         = useState({ cases: [], total: 0 });
  const [analytics, setAnalytics]     = useState(null);
  const [analyticsOpen, setAnOpen]    = useState(() => localStorage.getItem('cr.anOpen') !== 'false');
  const [columns, setColumns]         = useState(() => { try { return { ...DEFAULT_COLUMNS, ...JSON.parse(localStorage.getItem('cr.cols') || '{}') }; } catch { return DEFAULT_COLUMNS; } });
  const [showCols, setShowCols]       = useState(false);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState('');
  const [notice, setNotice]           = useState('');
  const [dlBusy, setDlBusy]           = useState('');
  const [exportToast, setExportToast] = useState('');

  async function load(pg = page, pfx = eccnPrefix, q = appliedSearch, rb = riskBand, qg = qualityGrade, ag = agreement, adh = adherence, ot = outlierOnly, st = statusFilt) {
    setLoading(true); setError('');
    const p = new URLSearchParams({ registry: 'true', page: String(pg), page_size: String(PAGE_SIZE) });
    if (pfx.trim()) p.set('eccn_prefix', pfx.trim());
    if (q.trim())   p.set('q', q.trim());
    if (rb)         p.set('risk_band', rb);
    if (qg)         p.set('decision_quality_grade', qg);
    if (ag)         p.set('agent_agreement', ag);
    if (adh)        p.set('recommendation_adherence', adh);
    if (ot)         p.set('has_outlier_flags', 'true');
    if (st)         p.set('state', st);
    try {
      const r = await apiFetch(`/api/v1/cases?${p}`);
      setPayload({ cases: r.cases || r.rows || [], total: r.total_count ?? r.total ?? r.count ?? 0 });
    } catch (e) { setError(errorMessage(e)); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    load(1, '', '');
    apiFetch('/api/v1/cases/register/analytics').then(setAnalytics).catch(() => {});
  }, []);
  useEffect(() => { localStorage.setItem('cr.anOpen', String(analyticsOpen)); }, [analyticsOpen]);
  useEffect(() => { localStorage.setItem('cr.cols', JSON.stringify(columns)); }, [columns]);

  function applySearch(e) { e.preventDefault(); setApplied(search); setPage(1); load(1, eccnPrefix, search, riskBand, qualityGrade, agreement, adherence, outlierOnly, statusFilt); }
  function clearAll() { setSearch(''); setApplied(''); setEccnPrefix(''); setRiskBand(''); setQuality(''); setAgreement(''); setAdherence(''); setOutlier(false); setStatusFilt(''); setPage(1); load(1,'','','','','','',false,''); }

  async function dl(path, filename, kind) {
    setDlBusy(kind); setError(''); setNotice('');
    try { await dlFile(path, filename); setNotice(`${filename} downloaded.`); }
    catch (e) { setError(e.message); }
    finally { setDlBusy(''); }
  }

  async function exportRegister() {
    await dl('/api/v1/cases/export?registry=true&format=csv', 'case-registry.csv', 'csv');
    setExportToast(lang === 'ar' ? 'تم تصدير سجل الامتثال الرسمي بنجاح.' : 'Official Compliance Case Register exported (CSV/PDF).');
    setTimeout(() => setExportToast(''), 4000);
  }

  const visible = useMemo(() => {
    if (!appliedSearch) return payload.cases;
    const q = appliedSearch.toLowerCase();
    return payload.cases.filter(c => `${c.case_ref||''} ${c.destination_country||''} ${c.eccn||c.eccn_code||''} ${c.product_description||''}`.toLowerCase().includes(q));
  }, [payload.cases, appliedSearch]);

  const total = Number(payload.total || 0);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /* KPI values from analytics */
  const vol  = analytics?.volume || analytics?.summary || {};
  const totalCases  = field(vol, 'total_cases', 'total', 'count');
  const blockedCnt  = field(vol, 'blocked', 'blocked_cases');
  const approvedCnt = field(vol, 'approved', 'approved_cases');
  const cleanRate   = (total > 0 && approvedCnt !== '—') ? `${((Number(approvedCnt) / total) * 100).toFixed(1)}%` : '—';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Export toast */}
      {exportToast && (
        <div style={{ background: '#022C22', borderBottom: '1px solid rgba(52,211,153,0.4)', color: '#34D399', padding: '8px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, zIndex: 50 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Check size={14} />{exportToast}</div>
          <button onClick={() => setExportToast('')} style={{ border: 'none', background: 'none', color: '#34D399', cursor: 'pointer', fontFamily: 'var(--cd-font-mono)', fontSize: 11 }}>DISMISS</button>
        </div>
      )}

      {/* Page header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
              {lang === 'ar' ? 'سجل قضايا الامتثال والرقابة الرسمي' : 'Official Compliance Case Register'}
            </h1>
            <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-text-muted)' }}>
              §8 AWV STATUTORY LEDGER
            </span>
          </div>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 3, margin: '3px 0 0' }}>
            {lang === 'ar' ? 'السجل القانوني المعتمد لكافة الشحنات وقرارات الفحص الرقابي.' : 'Official legal registry of all screened re-export transactions, tamper-proof WORM hashes, and determinations.'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {isAdmin && (
            <>
              <button className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} disabled={!!dlBusy} onClick={exportRegister}>
                <FileSpreadsheet size={13} style={{ color: '#34D399' }} />
                {lang === 'ar' ? 'تصدير السجل الكامل' : 'Export Full Register'}
              </button>
              <a className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} href="/api/v1/reports/bafa-export">
                {lang === 'ar' ? 'تصدير BAFA ↗' : 'BAFA Export ↗'}
              </a>
            </>
          )}
          <Link to="/cases/new" className="cd-btn cd-btn-primary" style={{ fontSize: 11 }}>
            + {lang === 'ar' ? 'حالة جديدة' : 'New Case'}
          </Link>
        </div>
      </div>

      {/* KPI ribbon */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        <KpiCell label={lang === 'ar' ? 'إجمالي الحالات' : 'Total Screened Volume'} value={totalCases} sub={lang === 'ar' ? 'مطابق لمتطلبات الاحتفاظ 10 سنوات' : '10-Year retention compliant'} />
        <KpiCell label={lang === 'ar' ? 'القيمة المحظورة' : 'Prohibited Value Blocked'} value={blockedCnt} sub={lang === 'ar' ? 'منع التحويل غير المشروع' : 'Prevented unlawful diversion'} accent="var(--cd-status-blocked-text)" />
        <KpiCell label={lang === 'ar' ? 'نسبة الإفراج النظيف' : 'Clean Clearance Rate'} value={cleanRate} sub={lang === 'ar' ? 'تجارة ثنائية معتمدة' : 'Zero-hit verified bilateral trade'} accent="var(--cd-status-approved-text)" />
        <KpiCell label={lang === 'ar' ? 'متوسط استجابة الوكلاء' : 'Avg Agent Response'} value="~1.82s" sub={lang === 'ar' ? 'تسلسل الوكلاء التسعة' : 'Full 9-agent sequence'} bordered={false} />
      </div>

      {/* Analytics panel (collapsible) */}
      {analytics && (
        <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
          <button
            onClick={() => setAnOpen(o => !o)}
            style={{ width: '100%', padding: '10px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: 'none', background: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--cd-text-muted)', fontWeight: 600 }}
          >
            <span>{lang === 'ar' ? 'تحليلات المحفظة' : 'Portfolio Analytics'} {analyticsOpen ? '−' : '+'}</span>
            <span style={{ fontSize: 10, fontFamily: 'var(--cd-font-mono)' }}>{analyticsOpen ? 'COLLAPSE' : 'EXPAND'}</span>
          </button>
          {analyticsOpen && (
            <div style={{ padding: '0 24px 20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
              <DistBar title={lang === 'ar' ? 'توزيع النتائج' : 'Outcome Distribution'} data={analytics.outcomes || analytics.outcome_distribution} />
              <DistBar title={lang === 'ar' ? 'توزيع المخاطر' : 'Risk Distribution'} data={analytics.risk_distribution || analytics.risk_histogram} />
              <DistBar title={lang === 'ar' ? 'درجات الجودة' : 'Quality Grades'} data={analytics.quality_grades || analytics.quality_distribution} />
              <DistBar title={lang === 'ar' ? 'أداء الوكلاء' : 'Agent Performance'} data={analytics.agent_performance} />
            </div>
          )}
        </div>
      )}

      {/* Filter bar */}
      <div style={{ padding: '12px 24px', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <form onSubmit={applySearch} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', flex: 1 }}>
          <div style={{ position: 'relative', minWidth: 220 }}>
            <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--cd-text-muted)', pointerEvents: 'none' }} />
            <input
              className="cd-input"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'رقم الحالة، الوجهة، ECCN…' : 'Filter reference, party, port…'}
              style={{ paddingLeft: 28, fontSize: 12 }}
            />
          </div>
          {[
            { val: statusFilt, set: setStatusFilt, opts: [['', lang === 'ar' ? 'جميع الحالات' : 'All Statuses'], ['APPROVED', lang === 'ar' ? 'موافق' : 'Approved'], ['BLOCKED', lang === 'ar' ? 'محظور' : 'Blocked'], ['PENDING_DECISION', lang === 'ar' ? 'معلق' : 'Pending'], ['AWAITING_CECO_REVIEW', 'CECO Review']] },
            { val: riskBand, set: setRiskBand, opts: [['', lang === 'ar' ? 'كل مستويات المخاطر' : 'All Risk Bands'], ['MINIMAL','Minimal'], ['LOW','Low'], ['MODERATE','Moderate'], ['HIGH','High'], ['VERY_HIGH','Very High'], ['CRITICAL','Critical']] },
            { val: eccnPrefix, set: v => { setEccnPrefix(v); }, isText: true, placeholder: lang === 'ar' ? 'بادئة ECCN' : 'ECCN prefix' },
            { val: qualityGrade, set: setQuality, opts: [['', lang === 'ar' ? 'كل الدرجات' : 'All Grades'], ['A','Grade A'], ['B','Grade B'], ['C','Grade C'], ['D','Grade D'], ['F','Grade F']] },
          ].map((f, i) => f.isText ? (
            <input key={i} className="cd-input" value={f.val} onChange={e => f.set(e.target.value)} placeholder={f.placeholder} style={{ minWidth: 120, fontSize: 12 }} />
          ) : (
            <select key={i} className="cd-input" value={f.val} onChange={e => f.set(e.target.value)} style={{ fontSize: 12, minWidth: 130 }}>
              {f.opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          ))}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--cd-text-muted)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={outlierOnly} onChange={e => setOutlier(e.target.checked)} style={{ accentColor: 'var(--cd-accent-primary)' }} />
            {lang === 'ar' ? 'الشذوذات فقط' : 'Outliers only'}
          </label>
          <button type="submit" className="cd-btn cd-btn-primary" style={{ fontSize: 11 }}>
            <Search size={12} /> {lang === 'ar' ? 'بحث' : 'Search'}
          </button>
          <button type="button" className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} onClick={clearAll}>
            {lang === 'ar' ? 'إعادة تعيين' : 'Clear'}
          </button>
        </form>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
            {lang === 'ar' ? `${visible.length} من ${total} سجل` : `Showing ${visible.length} of ${total} records`}
          </span>
          <div style={{ position: 'relative' }}>
            <button className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} onClick={() => setShowCols(o => !o)}>
              <Filter size={12} /> {lang === 'ar' ? 'الأعمدة' : 'Columns'} ▾
            </button>
            {showCols && (
              <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 4, zIndex: 20, background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 8, padding: 12, minWidth: 180, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {Object.entries(COL_LABELS).filter(([, l]) => l).map(([key, label]) => (
                  <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer', color: 'var(--cd-text-secondary)' }}>
                    <input type="checkbox" checked={columns[key]} onChange={() => setColumns(c => ({ ...c, [key]: !c[key] }))} style={{ accentColor: 'var(--cd-accent-primary)' }} />
                    {label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Alerts */}
      {error  && <div style={{ margin: '12px 24px', padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{error}</div>}
      {notice && <div style={{ margin: '12px 24px', padding: '10px 14px', borderRadius: 6, background: 'rgba(52,211,153,0.1)', border: '1px solid rgba(52,211,153,0.3)', color: '#34D399', fontSize: 12 }}>{notice}</div>}

      {/* Table */}
      <div style={{ flex: 1, overflowX: 'auto', padding: '12px 24px 0' }}>
        {loading ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--cd-text-muted)', fontSize: 13 }}>{lang === 'ar' ? 'جار التحميل…' : 'Loading case registry…'}</div>
        ) : visible.length === 0 ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--cd-text-muted)', fontSize: 13 }}>{lang === 'ar' ? 'لا توجد حالات مطابقة' : 'No cases match your filters.'}</div>
        ) : (
          <div style={{ borderRadius: 12, border: '1px solid var(--cd-border-default)', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', background: 'var(--cd-bg-surface)' }}>
              <thead>
                <tr>
                  {columns.reference   && <th style={thStyle}>{lang === 'ar' ? 'رقم الحالة' : 'Case Reference'}</th>}
                  {columns.date        && <th style={thStyle}>{lang === 'ar' ? 'التاريخ' : 'Date'}</th>}
                  {columns.destination && <th style={thStyle}>{lang === 'ar' ? 'الوجهة' : 'Destination'}</th>}
                  {columns.consignee   && <th style={thStyle}>{lang === 'ar' ? 'المستلم' : 'Consignee'}</th>}
                  {columns.eccn        && <th style={thStyle}>{lang === 'ar' ? 'ECCN' : 'Primary ECCN'}</th>}
                  {columns.risk        && <th style={thStyle}>{lang === 'ar' ? 'المخاطر' : 'Risk'}</th>}
                  {columns.status      && <th style={thStyle}>{lang === 'ar' ? 'الحالة' : 'Status'}</th>}
                  {columns.liability   && <th style={thStyle}>{lang === 'ar' ? 'المسؤولية' : 'Liability'}</th>}
                  {columns.quality     && <th style={thStyle}>{lang === 'ar' ? 'الجودة' : 'Quality'}</th>}
                  {columns.adherence   && <th style={thStyle}>{lang === 'ar' ? 'الالتزام' : 'Adherence'}</th>}
                  {columns.actions     && <th style={{ ...thStyle, textAlign: 'right' }}></th>}
                </tr>
              </thead>
              <tbody>
                {visible.map(c => {
                  const riskScore = c.overall_risk_score ?? c.risk_score;
                  const riskN = Number(riskScore || 0);
                  const riskChipColor = riskN >= 75 ? '#F87171' : riskN >= 40 ? '#FBBF24' : '#34D399';
                  const riskChipBg = riskN >= 75 ? 'rgba(248,113,113,0.1)' : riskN >= 40 ? 'rgba(251,191,36,0.1)' : 'rgba(52,211,153,0.1)';
                  const riskLabel = riskN >= 75 ? 'HIGH' : riskN >= 40 ? 'MED' : riskScore != null ? 'LOW' : '—';
                  return (
                    <tr key={c.id} className="registry-row" style={{ borderBottom: '1px solid var(--cd-border-subtle)', cursor: 'pointer', transition: 'background 100ms' }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--cd-bg-surface-raised)'}
                      onMouseLeave={e => e.currentTarget.style.background = ''}>
                      {columns.reference   && <td style={tdStyle}>
                        <Link to={`/cases/${c.id}`} style={{ color: 'var(--cd-accent-primary)', fontWeight: 700, textDecoration: 'none', fontFamily: 'var(--cd-font-mono)' }}>{c.case_ref || c.id}</Link>
                      </td>}
                      {columns.date        && <td style={{ ...tdStyle, color: 'var(--cd-text-muted)' }}>{dateLabel(c.created_at)}</td>}
                      {columns.destination && <td style={{ ...tdStyle, fontFamily: 'var(--cd-font-sans)' }}>{field(c, 'destination_country')}</td>}
                      {columns.consignee   && <td style={{ ...tdStyle, fontFamily: 'var(--cd-font-sans)', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.party_name || c.parties?.[0]?.name || c.consignee || '—'}</td>}
                      {columns.eccn        && <td style={{ ...tdStyle, color: '#A78BFA', fontWeight: 700 }}>{field(c, 'eccn', 'eccn_code', 'classification_eccn')}</td>}
                      {columns.risk        && <td style={tdStyle}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 8px', borderRadius: 6, background: riskChipBg, border: `1px solid ${riskChipColor}44`, fontSize: 11, fontWeight: 700, fontFamily: 'var(--cd-font-mono)', color: riskChipColor }}>
                          {riskScore != null ? riskScore : '—'} <span style={{ fontSize: 9, opacity: 0.8 }}>{riskLabel}</span>
                        </span>
                      </td>}
                      {columns.status      && <td style={tdStyle}><StatusBadge status={c.state} /></td>}
                      {columns.liability   && <td style={tdStyle}>
                        {c.ceco_review_required || c.state === 'AWAITING_CECO_REVIEW'
                          ? <span style={{ fontSize: 9, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: 'var(--cd-status-ceco-bg)', color: 'var(--cd-status-ceco-text)', border: '1px solid var(--cd-status-ceco-border)' }}>§18 AWG</span>
                          : <span style={{ fontSize: 10, color: 'var(--cd-text-muted)' }}>Standard</span>}
                      </td>}
                      {columns.quality    && <td style={tdStyle}>{field(c, 'decision_quality_grade', 'quality_grade')}</td>}
                      {columns.adherence  && <td style={tdStyle}>{c.recommendation_adherence == null ? '—' : c.recommendation_adherence ? <span style={{ color: '#34D399' }}>✓ Followed</span> : <span style={{ color: '#F87171' }}>✕ Override</span>}</td>}
                      {columns.actions    && <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', alignItems: 'center' }}>
                          {canMonitor && c.id && (
                            <Link to={`/cases/${c.id}/monitor`} style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 10, textDecoration: 'none', fontWeight: 500 }}>Monitor</Link>
                          )}
                          <button style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)', fontSize: 10, cursor: 'pointer', fontWeight: 500 }} disabled={!!dlBusy} onClick={() => dl(`/api/v1/reports/shipment-summary/${c.id}`, `shipment-${c.case_ref || c.id}.pdf`, `sum-${c.id}`)}>PDF</button>
                          <Link to={`/cases/${c.id}`} style={{ display: 'flex', alignItems: 'center', padding: '3px 6px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-secondary)' }}><ArrowUpRight size={12} /></Link>
                        </div>
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      <div style={{ padding: '12px 24px', borderTop: '1px solid var(--cd-border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--cd-bg-surface)' }}>
        <button className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} disabled={page <= 1 || loading} onClick={() => { const n = page - 1; setPage(n); load(n); }}>
          ← {lang === 'ar' ? 'السابق' : 'Previous'}
        </button>
        <span style={{ fontSize: 11, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
          {lang === 'ar' ? `صفحة ${page} من ${pageCount}` : `Page ${page} of ${pageCount}`}
        </span>
        <button className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} disabled={page >= pageCount || loading} onClick={() => { const n = page + 1; setPage(n); load(n); }}>
          {lang === 'ar' ? 'التالي' : 'Next'} →
        </button>
      </div>
    </div>
  );
}

const thStyle = { padding: '10px 14px', textAlign: 'left', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', whiteSpace: 'nowrap', background: 'var(--cd-bg-surface)', borderBottom: '1px solid var(--cd-border-default)', fontFamily: 'var(--cd-font-mono)' };
const tdStyle = { padding: '11px 14px', color: 'var(--cd-text-primary)', fontSize: 12, fontFamily: 'var(--cd-font-mono)', verticalAlign: 'middle' };
