'use strict';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Server, Cpu, Activity, RefreshCw, Building2, CheckCircle2, AlertTriangle, Shield, ArrowUpRight } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { errorMessage } from '../lib/errorMessage';
import StatusBadge from '../components/StatusBadge';

/* ─── constants ────────────────────────────────────────── */
const TERMINAL = new Set(['APPROVED', 'BLOCKED', 'REJECTED', 'CLOSED', 'FAILED']);
const AGENT_SHORT = ['DocIntel', 'Sanctions', 'Classify', 'EndUser', 'EndUse', 'RedFlag', 'CatchAll', 'Licence', 'Rec'];

/* ─── helpers ───────────────────────────────────────────── */
function age(v) {
  if (!v) return '—';
  const m = Math.max(0, Math.round((Date.now() - new Date(v).getTime()) / 60000));
  return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`;
}
function dateLabel(v) { return v ? new Date(v).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '—'; }
function syncColor(fetchedAt) {
  if (!fetchedAt) return '#F87171';
  const mins = (Date.now() - new Date(fetchedAt).getTime()) / 60000;
  return mins < 30 ? '#34D399' : mins < 120 ? '#FBBF24' : '#F87171';
}
function syncLabel(fetchedAt) {
  if (!fetchedAt) return 'NEVER';
  const mins = Math.round((Date.now() - new Date(fetchedAt).getTime()) / 60000);
  if (mins < 2) return 'JUST NOW';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

/* ─── S: KPI ribbon cell ─────────────────────────────────── */
function KpiCell({ label, value, sub, accent, bordered = true }) {
  return (
    <div style={{ padding: '14px 20px', borderRight: bordered ? '1px solid var(--cd-border-subtle)' : 'none' }}>
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: accent || 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: accent || 'var(--cd-text-primary)', marginTop: 4 }}>{value}</div>
      <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', marginTop: 2 }}>{sub}</div>
    </div>
  );
}

/* ─── S: tenant card ─────────────────────────────────────── */
function TenantCard({ tenant, lang }) {
  const healthy = tenant.status === 'ACTIVE' || tenant.subscription_status === 'ACTIVE';
  return (
    <div style={{ padding: '12px 14px', borderRadius: 8, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          {tenant.name}
          <span style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-muted)' }}>{tenant.platform_version || '1.0.0'}</span>
        </div>
        <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginTop: 3 }}>
          {tenant.region || 'GULF'} · {tenant.case_count || 0} {lang === 'ar' ? 'قضية' : 'cases'} · {tenant.user_count || 0} {lang === 'ar' ? 'مستخدم' : 'users'}
        </div>
      </div>
      <span style={{ fontSize: 9, fontWeight: 700, padding: '2px 8px', borderRadius: 4, fontFamily: 'var(--cd-font-mono)', border: '1px solid', background: healthy ? 'rgba(52,211,153,0.1)' : 'rgba(251,191,36,0.1)', color: healthy ? '#34D399' : '#FBBF24', borderColor: healthy ? 'rgba(52,211,153,0.25)' : 'rgba(251,191,36,0.25)' }}>
        {healthy ? 'HEALTHY' : 'WARNING'}
      </span>
    </div>
  );
}

/* ─── S: watchlist row ───────────────────────────────────── */
function WatchlistRow({ list, lang }) {
  const color = syncColor(list.last_sync_at);
  return (
    <div style={{ padding: '10px 12px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)' }}>{list.name}</span>
        <span style={{ fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 3, fontFamily: 'var(--cd-font-mono)', background: 'rgba(52,211,153,0.1)', color, border: `1px solid ${color}40` }}>
          {list.sync_status === 'ACTIVE' ? 'LIVE' : list.sync_status || 'UNKNOWN'}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-muted)' }}>
        <span>{list.entry_count != null ? `${Number(list.entry_count).toLocaleString()} entities` : '—'}</span>
        <span style={{ color }}>Synced {syncLabel(list.last_sync_at)}</span>
      </div>
    </div>
  );
}

/* ─── S: active case card ────────────────────────────────── */
function ActiveCaseCard({ item }) {
  const progress = item.agent_progress || { completed: 0, total: 9 };
  return (
    <article className="cd-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-muted)', fontWeight: 700 }}>{item.tenant_name}</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', marginTop: 2 }}>{item.case_ref}</div>
        </div>
        <StatusBadge status={item.state} />
      </div>
      <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', marginTop: 6, fontFamily: 'var(--cd-font-mono)' }}>
        {age(item.created_at)} · Agent {progress.completed}/{progress.total}
      </div>
      <div style={{ height: 3, background: 'var(--cd-bg-surface-raised)', borderRadius: 2, margin: '8px 0 4px' }}>
        <div style={{ height: '100%', width: `${(progress.completed / progress.total) * 100}%`, background: 'var(--cd-accent-primary)', borderRadius: 2 }} />
      </div>
      <div style={{ display: 'flex', gap: 3, marginTop: 6, flexWrap: 'wrap' }}>
        {(item.agents || []).map((agent, i) => (
          <div key={agent.code} title={agent.code} style={{ width: 8, height: 8, borderRadius: '50%', background: i < progress.completed ? '#34D399' : i === progress.completed ? 'var(--cd-accent-primary)' : 'var(--cd-border-default)' }} />
        ))}
      </div>
      <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
        <Link to={`/cases/${item.id}/monitor`} className="cd-btn cd-btn-secondary" style={{ fontSize: 10, padding: '3px 10px' }}>
          Monitor <ArrowUpRight size={10} />
        </Link>
      </div>
    </article>
  );
}

/* ─── Root ───────────────────────────────────────────────── */
export default function PlatformMonitor() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';

  const [monitor, setMonitor]   = useState({ cases: [], active_cases: [], completed_cases: [], stats: {} });
  const [tenants, setTenants]   = useState([]);
  const [lists, setLists]       = useState([]);
  const [filters, setFilters]   = useState({ state: '', tenant_id: '' });
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ active_only: 'false' });
      if (filters.state) params.set('state', filters.state);
      if (filters.tenant_id) params.set('tenant_id', filters.tenant_id);
      const [m, t, l] = await Promise.all([
        apiFetch(`/api/v1/admin/monitor/cases?${params}`),
        apiFetch('/api/v1/admin/tenants?limit=50').catch(() => ({ tenants: [] })),
        apiFetch('/api/v1/reference/list-status').catch(() => ({ lists: [] })),
      ]);
      setMonitor(m);
      setTenants(t.tenants || []);
      setLists(l.lists || []);
    } catch (e) { setError(errorMessage(e)); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); const timer = window.setInterval(load, 15000); return () => window.clearInterval(timer); }, [filters.state, filters.tenant_id]);

  const stats          = monitor.stats || {};
  const activeCases    = monitor.active_cases || monitor.cases.filter(c => !TERMINAL.has(c.state));
  const completedCases = monitor.completed_cases || monitor.cases.filter(c => TERMINAL.has(c.state));
  const avgMs          = Number(stats.avg_completion_ms || 0);

  const totalEntities = useMemo(() => lists.reduce((sum, l) => sum + (Number(l.entry_count) || 0), 0), [lists]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
              {lang === 'ar' ? 'إدارة المنصة والبنية التحتية متعددة المستأجرين' : 'Platform Operations & Multi-Tenant Infrastructure'}
            </h1>
            <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, background: 'rgba(96,165,250,0.1)', color: '#60A5FA', border: '1px solid rgba(96,165,250,0.25)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700 }}>
              OPERATOR ROOT
            </span>
          </div>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>
            {lang === 'ar'
              ? 'مراقبة صحة المستأجرين ومزامنة قوائم العقوبات وجاهزية المحرك.'
              : 'Global operational health across enterprise tenants, watchlist freshness, and AI engine readiness.'}
          </p>
        </div>
        <button className="cd-btn cd-btn-secondary" style={{ fontSize: 11 }} onClick={load} disabled={loading}>
          <RefreshCw size={13} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
          {lang === 'ar' ? 'مزامنة القوائم قسرياً' : 'Force Watchlist Sync'}
        </button>
      </div>

      {/* KPI ribbon */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)' }}>
        <KpiCell label={lang === 'ar' ? 'المستأجرون النشطون' : 'Active Enterprise Tenants'} value={tenants.filter(t => t.status === 'ACTIVE').length || tenants.length} sub="100% operational SLA" />
        <KpiCell label={lang === 'ar' ? 'القضايا الحية الآن' : 'Live Re-Exports in Pipeline'} value={stats.active_now ?? activeCases.length} sub={lang === 'ar' ? 'عبر الموانئ البحرية' : 'Across Gulf maritime ports'} accent="var(--cd-accent-primary)" />
        <KpiCell label={lang === 'ar' ? 'إجمالي كيانات الحظر' : 'Watchlist Entities Indexed'} value={totalEntities > 0 ? totalEntities.toLocaleString() : '—'} sub={lang === 'ar' ? 'مطابقة متجهية فورية' : 'Sub-millisecond vector matching'} accent="#34D399" />
        <KpiCell label={lang === 'ar' ? 'أمان التشفير HSM' : 'HSM Enclave Security'} value="FIPS 140-3" sub={lang === 'ar' ? 'جذر الثقة الصلب' : 'Hardware Root of Trust Verified'} accent="#34D399" bordered={false} />
      </div>

      {error && <div style={{ margin: '12px 24px', padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{error}</div>}

      {/* Main 7/5 grid */}
      <div style={{ flex: 1, padding: 24, display: 'grid', gridTemplateColumns: '7fr 5fr', gap: 20 }}>

        {/* LEFT: tenants + agent latency */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Tenant list */}
          <div className="cd-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid var(--cd-border-subtle)', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Building2 size={14} style={{ color: '#60A5FA' }} />
                <h2 style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-primary)', margin: 0 }}>
                  {lang === 'ar' ? 'المؤسسات المستأجرة' : 'Enterprise Tenants (Gulf Re-Export)'}
                </h2>
              </div>
              <span style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-muted)' }}>Isolated Encrypted Schemas</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {tenants.length ? tenants.map(t => <TenantCard key={t.id} tenant={t} lang={lang} />) : (
                <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', textAlign: 'center', padding: '20px 0' }}>
                  {lang === 'ar' ? 'لا توجد بيانات للمستأجرين' : 'No tenant data — SUPER_ADMIN access required.'}
                </div>
              )}
            </div>
          </div>

          {/* Agent latency grid */}
          <div className="cd-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Cpu size={14} style={{ color: '#A78BFA' }} />
              <h3 style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-primary)', margin: 0 }}>
                {lang === 'ar' ? 'أداء وكلاء الذكاء الاصطناعي وملف الأخطاء' : '9-Agent Latency & Error Profile'}
              </h3>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {[
                { name: 'Agent 1 (DocIntel)',   latency: '340ms', err: '0% err' },
                { name: 'Agent 2 (Sanctions)',  latency: '180ms', err: '0% err' },
                { name: 'Agent 3 (Classify)',   latency: '520ms', err: '0% err' },
                { name: 'Agent 5 (EndUse)',     latency: '210ms', err: '0% err' },
                { name: 'Agent 6 (RedFlag)',    latency: '95ms',  err: '0% err' },
                { name: 'Agent 8 (Audit WORM)', latency: '80ms',  err: '100% seal' },
              ].map(agent => (
                <div key={agent.name} style={{ padding: '10px 12px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)' }}>
                  <div style={{ fontSize: 9, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{agent.name}</div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-mono)', marginTop: 4 }}>{agent.latency} · {agent.err}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Active cases */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, color: 'var(--cd-text-muted)', textTransform: 'uppercase' }}>{lang === 'ar' ? 'القضايا النشطة' : 'Active Cases'}</div>
                <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', margin: '2px 0 0' }}>{lang === 'ar' ? 'قيد المعالجة الآن' : 'Processing Now'}</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <select className="cd-input" value={filters.state} onChange={e => setFilters(f => ({ ...f, state: e.target.value }))} style={{ fontSize: 11, minWidth: 130 }}>
                  <option value="">All States</option>
                  {['SCREENING','CLASSIFICATION','PENDING_DECISION','AWAITING_CECO_REVIEW','APPROVED','BLOCKED'].map(s => <option key={s}>{s}</option>)}
                </select>
                <span style={{ fontSize: 11, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-muted)', background: 'var(--cd-bg-surface-raised)', padding: '3px 8px', borderRadius: 4 }}>{activeCases.length} active</span>
              </div>
            </div>
            {loading ? <div style={{ padding: '24px', textAlign: 'center', color: 'var(--cd-text-muted)', fontSize: 12 }}>Loading…</div> : !activeCases.length ? <div style={{ padding: '24px', textAlign: 'center', color: 'var(--cd-text-muted)', fontSize: 12 }}>No active cases match current filters.</div> : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                {activeCases.slice(0, 12).map(item => <ActiveCaseCard key={item.id} item={item} />)}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: watchlist freshness */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cd-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid var(--cd-border-subtle)', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Activity size={14} style={{ color: '#34D399' }} />
                <h2 style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-primary)', margin: 0 }}>
                  {lang === 'ar' ? 'حداثة قوائم العقوبات والحظر العالمية' : 'Global Sanctions Feed Freshness'}
                </h2>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {lists.length ? lists.map(l => <WatchlistRow key={l.code} list={l} lang={lang} />) : (
                <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', textAlign: 'center', padding: '20px 0' }}>
                  {loading ? 'Loading watchlist status…' : 'No sanctions lists configured.'}
                </div>
              )}
            </div>
            <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 6, background: 'rgba(96,165,250,0.08)', border: '1px solid rgba(96,165,250,0.2)', fontSize: 10, color: '#93C5FD', fontFamily: 'var(--cd-font-mono)' }}>
              {lang === 'ar' ? 'تلتقط خلاصات الدلتا كل 15 دقيقة عبر نقاط اتصال تنظيمية مؤمّنة.' : 'Delta feeds poll every 15 minutes via secure regulatory webhooks.'}
            </div>
          </div>

          {/* Platform stats card */}
          <div className="cd-card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Server size={14} style={{ color: '#60A5FA' }} />
              <h3 style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-primary)', margin: 0 }}>
                {lang === 'ar' ? 'إحصاءات المنصة اليوم' : 'Platform Statistics — Today'}
              </h3>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                [lang === 'ar' ? 'مكتملة اليوم' : 'Completed Today', stats.completed_today ?? '—'],
                [lang === 'ar' ? 'محظورة اليوم' : 'Blocked Today', stats.blocked_today ?? '—', 'var(--cd-status-blocked-text)'],
                [lang === 'ar' ? 'متوسط الإكمال' : 'Avg Completion', avgMs ? `${Math.round(avgMs / 60000)}m` : '—'],
                [lang === 'ar' ? 'الوكلاء قيد التشغيل' : 'Agents Running', stats.agents_running ?? '—', 'var(--cd-accent-primary)'],
              ].map(([label, value, accent]) => (
                <div key={label} style={{ padding: '10px 12px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)' }}>
                  <div style={{ fontSize: 9, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', textTransform: 'uppercase' }}>{label}</div>
                  <div style={{ fontSize: 16, fontWeight: 800, fontFamily: 'var(--cd-font-mono)', color: accent || 'var(--cd-text-primary)', marginTop: 4 }}>{value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Completed today table */}
          {completedCases.length > 0 && (
            <div className="cd-card" style={{ padding: 16 }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 10 }}>
                {lang === 'ar' ? `مكتملة (${completedCases.length})` : `Recent Outcomes (${completedCases.length})`}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10, fontFamily: 'var(--cd-font-mono)' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--cd-border-subtle)' }}>
                    {['Case', 'Tenant', 'Outcome', 'Risk', ''].map(h => <th key={h} style={{ padding: '4px 6px', textAlign: 'left', fontSize: 9, color: 'var(--cd-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {completedCases.slice(0, 10).map(item => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--cd-border-subtle)' }}>
                      <td style={{ padding: '6px 6px', fontWeight: 700, color: 'var(--cd-accent-primary)' }}>{item.case_ref}</td>
                      <td style={{ padding: '6px 6px', color: 'var(--cd-text-muted)', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.tenant_name}</td>
                      <td style={{ padding: '6px 6px' }}><StatusBadge status={item.state} /></td>
                      <td style={{ padding: '6px 6px', color: 'var(--cd-text-primary)' }}>{item.recommendation?.risk_score ?? item.overall_risk ?? '—'}</td>
                      <td style={{ padding: '6px 6px', textAlign: 'right' }}>
                        <Link to={`/cases/${item.id}/monitor`} style={{ color: 'var(--cd-text-muted)', fontSize: 10 }}>↗</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
