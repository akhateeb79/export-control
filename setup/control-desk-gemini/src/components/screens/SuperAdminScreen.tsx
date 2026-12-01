import React from 'react';
import { Language } from '../../types';
import { getT } from '../../i18n';
import { 
  Server, 
  Cpu, 
  Activity, 
  Lock, 
  ShieldCheck, 
  RefreshCw, 
  Building2, 
  CheckCircle2, 
  AlertTriangle 
} from 'lucide-react';

interface SuperAdminScreenProps {
  lang: Language;
}

export const SuperAdminScreen: React.FC<SuperAdminScreenProps> = ({ lang }) => {
  const t = getT(lang);

  const tenants = [
    { id: 't-1', name: 'Gulf Advanced Dynamics FZE', region: 'UAE (Jebel Ali)', activeCases: 48, status: 'Healthy', version: 'v4.2.1' },
    { id: 't-2', name: 'Yanbu Petrochemical Consortium', region: 'Saudi Arabia (Yanbu)', activeCases: 112, status: 'Healthy', version: 'v4.2.1' },
    { id: 't-3', name: 'Al-Batinah Precision Engineering', region: 'Oman (Sohar)', activeCases: 19, status: 'Warning', version: 'v4.2.0' },
    { id: 't-4', name: 'Red Sea Industrial Machining FZ', region: 'Saudi Arabia (KAP)', activeCases: 34, status: 'Healthy', version: 'v4.2.1' },
  ];

  const watchlists = [
    { name: 'BIS Denied Persons List (US Commerce)', records: '14,892 entities', lastSync: '8 minutes ago', status: 'SYNCHRONIZED' },
    { name: 'OFAC Specially Designated Nationals (SDN)', records: '28,410 entities', lastSync: '12 minutes ago', status: 'SYNCHRONIZED' },
    { name: 'EU Consolidated Sanctions List', records: '9,340 entities', lastSync: '24 minutes ago', status: 'SYNCHRONIZED' },
    { name: 'UN Security Council Consolidated List', records: '4,102 entities', lastSync: '1 hour ago', status: 'SYNCHRONIZED' },
    { name: 'UK HM Treasury OFSI Consolidated', records: '6,780 entities', lastSync: '45 minutes ago', status: 'SYNCHRONIZED' },
  ];

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* Header */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'إدارة المنصة العامة والبنية التحتية' : 'Platform Operations & Multi-Tenant Infrastructure'}
            </h1>
            <span className="text-[11px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 font-mono font-semibold border border-blue-500/20">
              OPERATOR ROOT
            </span>
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'مراقبة صحة المستأجرين ومزامنة قوائم الحظر العالمية وجاهزية محرك الذكاء الاصطناعي.'
              : 'Global operational health across all enterprise tenants, watchlist freshness feeds, and cryptographic enclaves.'}
          </p>
        </div>

        <button className="cd-btn cd-btn-secondary text-xs flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'مزامنة القوائم قسرياً' : 'Force Watchlist Sync'}</span>
        </button>
      </div>

      {/* Operator System Health Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)]">
        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'المؤسسات النشطة (الخليج)' : 'Active Enterprise Tenants'}
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-text-primary)] mt-1 tabular-nums">
            4
          </div>
          <div className="text-[10px] text-emerald-400 mt-0.5">
            100% operational SLA
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'معاملات التصدير الجارية الآن' : 'Live Re-Exports in Pipeline'}
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-text-primary)] mt-1 tabular-nums">
            142
          </div>
          <div className="text-[10px] text-[var(--cd-text-muted)] mt-0.5">
            Across 6 Gulf maritime ports
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'إجمالي كيانات الحظر المفهرسة' : 'Watchlist Entities Indexed'}
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400 mt-1 tabular-nums">
            63,524
          </div>
          <div className="text-[10px] text-emerald-400/80 mt-0.5">
            Sub-millisecond Vector matching
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'حالة أجهزة التشفير HSM' : 'HSM Enclave Security'}
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400 mt-1 tabular-nums">
            FIPS 140-3
          </div>
          <div className="text-[10px] text-emerald-400/80 mt-0.5">
            Hardware Root of Trust Verified
          </div>
        </div>
      </div>

      {/* Main Grid: Tenants on Left, Watchlist Freshness on Right */}
      <div className="flex-1 p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Tenants List (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--cd-border-subtle)]">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-400" />
                <h2 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                  {lang === 'ar' ? 'المؤسسات المستأجرة للنظام' : 'Enterprise Tenants (Gulf Re-Export)'}
                </h2>
              </div>
              <span className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                Isolated Encrypted Schemas
              </span>
            </div>

            <div className="space-y-2">
              {tenants.map((tenant) => (
                <div
                  key={tenant.id}
                  className="p-3 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-between text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-[var(--cd-text-primary)] flex items-center gap-2">
                      <span>{tenant.name}</span>
                      <span className="font-mono text-[10px] text-[var(--cd-text-muted)]">
                        {tenant.version}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--cd-text-muted)] font-mono">
                      {tenant.region} · {tenant.activeCases} active shipments
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        tenant.status === 'Healthy'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      }`}
                    >
                      {tenant.status.toUpperCase()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 9-Agent Latency Benchmarks */}
          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-purple-400" />
              <h3 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                {lang === 'ar' ? 'أداء وكلاء الذكاء الاصطناعي على المنصة' : '9-Agent Latency & Error Profile'}
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-xs">
              <div className="p-2.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)]">
                <div className="text-[10px] text-[var(--cd-text-muted)]">Agent 1 (DocIntel)</div>
                <div className="font-bold text-[var(--cd-text-primary)] mt-1">340 ms · 0% err</div>
              </div>
              <div className="p-2.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)]">
                <div className="text-[10px] text-[var(--cd-text-muted)]">Agent 2 (Sanctions)</div>
                <div className="font-bold text-[var(--cd-text-primary)] mt-1">180 ms · 0% err</div>
              </div>
              <div className="p-2.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)]">
                <div className="text-[10px] text-[var(--cd-text-muted)]">Agent 8 (Audit WORM)</div>
                <div className="font-bold text-[var(--cd-text-primary)] mt-1">80 ms · 100% seal</div>
              </div>
            </div>
          </div>
        </div>

        {/* Global Sanctions Watchlist Freshness (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--cd-border-subtle)]">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <h2 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                  {lang === 'ar' ? 'تحديث قوائم الحظر والعقوبات العالمية' : 'Global Sanctions Feed Freshness'}
                </h2>
              </div>
            </div>

            <div className="space-y-2.5">
              {watchlists.map((wl, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-[var(--cd-text-primary)]">
                      {wl.name}
                    </span>
                    <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                      LIVE
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[var(--cd-text-muted)]">
                    <span>{wl.records}</span>
                    <span>Synced {wl.lastSync}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-2.5 rounded bg-blue-950/20 border border-blue-500/20 text-[11px] text-blue-300 font-mono">
              Delta feeds poll every 15 minutes via secure regulatory webhooks.
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
