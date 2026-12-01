import React, { useState } from 'react';
import { Language, ShipmentCase } from '../../types';
import { getT } from '../../i18n';
import { mockCases } from '../../mockData';
import { 
  AlertOctagon, 
  Search, 
  ArrowUpRight, 
  ShieldAlert, 
  CheckCircle2, 
  Clock, 
  Filter, 
  SlidersHorizontal,
  ChevronRight,
  RefreshCw,
  ExternalLink
} from 'lucide-react';

interface OfficerDashboardScreenProps {
  lang: Language;
  onSelectCase: (caseId: string) => void;
  onNavigateToIntake: () => void;
  onNavigateToLiveMonitor: () => void;
}

export const OfficerDashboardScreen: React.FC<OfficerDashboardScreenProps> = ({
  lang,
  onSelectCase,
  onNavigateToIntake,
  onNavigateToLiveMonitor,
}) => {
  const t = getT(lang);
  const [filter, setFilter] = useState<'ALL' | 'BLOCKED' | 'PENDING' | 'APPROVED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredCases = mockCases.filter((c) => {
    if (filter !== 'ALL' && c.status !== filter) return false;
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      return (
        c.referenceNo.toLowerCase().includes(q) ||
        c.originPort.toLowerCase().includes(q) ||
        c.destinationCountry.toLowerCase().includes(q) ||
        c.parties.some((p) => p.name.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* Page Header */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'لوحة تحكم ضابط الامتثال اليومية' : 'Compliance Officer Daily Operations'}
            </h1>
            <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--cd-accent-subtle)] text-[var(--cd-accent-primary)] font-mono font-semibold">
              LIVE WORKBENCH
            </span>
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'مراقبة الشحنات الجارية والبت في تنبيهات الحظر وتحديد متطلبات ECCN.'
              : 'Review automated 9-agent determinations, resolve watchlist hits, and sign clearance permits.'}
          </p>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={onNavigateToLiveMonitor}
            className="cd-btn cd-btn-secondary text-xs flex items-center gap-1.5"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{lang === 'ar' ? 'المراقب المباشر للوكلاء' : 'Live Agent Pipeline'}</span>
          </button>
          <button
            onClick={onNavigateToIntake}
            className="cd-btn cd-btn-primary text-xs"
          >
            + {t.createCase}
          </button>
        </div>
      </div>

      {/* KPI / Metric Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)]">
        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'شحنات قيد الفحص اليوم' : 'Active Intake Today'}
          </div>
          <div className="text-xl font-bold font-mono text-[var(--cd-text-primary)] mt-1 tabular-nums">
            18
          </div>
          <div className="text-[10px] text-[var(--cd-text-muted)] mt-0.5 flex items-center gap-1">
            <span className="text-emerald-400">9-Agent Auto</span> · 100% manifest extraction
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)] bg-[var(--cd-status-blocked-bg)]/40">
          <div className="text-[11px] font-semibold text-[var(--cd-status-blocked-text)] uppercase tracking-wider flex items-center gap-1">
            <AlertOctagon className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'حالات محظورة فوراً' : 'Blocked / Sanctioned'}</span>
          </div>
          <div className="text-xl font-bold font-mono text-[var(--cd-status-blocked-text)] mt-1 tabular-nums">
            1
          </div>
          <div className="text-[10px] text-[var(--cd-status-blocked-text)]/80 mt-0.5">
            BIS Denied Persons Hit · Immediate Stop
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)] bg-[var(--cd-status-pending-bg)]/30">
          <div className="text-[11px] font-semibold text-[var(--cd-status-pending-text)] uppercase tracking-wider">
            {lang === 'ar' ? 'بانتظار تصديق المستندات' : 'Pending Verification'}
          </div>
          <div className="text-xl font-bold font-mono text-[var(--cd-status-pending-text)] mt-1 tabular-nums">
            1
          </div>
          <div className="text-[10px] text-[var(--cd-status-pending-text)]/80 mt-0.5">
            EUC Consular Attestation Missing
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-semibold text-[var(--cd-status-approved-text)] uppercase tracking-wider">
            {lang === 'ar' ? 'شحنات مصرح بها' : 'Cleared & Exported'}
          </div>
          <div className="text-xl font-bold font-mono text-[var(--cd-status-approved-text)] mt-1 tabular-nums">
            16
          </div>
          <div className="text-[10px] text-[var(--cd-status-approved-text)]/80 mt-0.5">
            Zero-hit clean bilateral clearance
          </div>
        </div>
      </div>

      {/* Three Column Master Workstation Layout */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        
        {/* Column 1: Action Queue (Urgent Hits & Required Officer Interventions) - 3 cols */}
        <div className="lg:col-span-3 border-e border-[var(--cd-border-default)] p-4 space-y-4 overflow-y-auto bg-[var(--cd-bg-surface)]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
              {lang === 'ar' ? 'طابور الإجراءات العاجلة' : 'Action Queue'}
            </h2>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--cd-status-blocked-bg)] text-[var(--cd-status-blocked-text)] font-bold">
              2 URGENT
            </span>
          </div>

          {/* Action Item 1: High-Severity Prohibited Sanctions Hit */}
          <div
            onClick={() => onSelectCase('case-8819')}
            className="p-3.5 rounded-lg border border-[var(--cd-status-blocked-border)] bg-[var(--cd-status-blocked-bg)] hover:border-red-400 transition-colors cursor-pointer space-y-2 group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-[var(--cd-status-blocked-text)] uppercase">
                CRITICAL STOP ORDER
              </span>
              <span className="text-[10px] font-mono text-[var(--cd-status-blocked-text)]">
                4m ago
              </span>
            </div>
            <div className="text-xs font-bold text-[var(--cd-text-primary)] group-hover:underline">
              CD-DXB-2026-8819
            </div>
            <div className="text-[11px] text-[var(--cd-text-secondary)] line-clamp-2">
              Shenzhen Micro-Optics Corp matched 98.4% against BIS Entity List. ECCN 6A002.a.1.
            </div>
            <div className="pt-1 flex items-center justify-between text-[11px] font-semibold text-[var(--cd-status-blocked-text)]">
              <span>Personal Liability Alert</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </div>
          </div>

          {/* Action Item 2: Pending EUC End-User Review */}
          <div
            onClick={() => onSelectCase('case-9104')}
            className="p-3.5 rounded-lg border border-[var(--cd-status-pending-border)] bg-[var(--cd-status-pending-bg)] hover:border-amber-400 transition-colors cursor-pointer space-y-2 group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold text-[var(--cd-status-pending-text)] uppercase">
                CECO SIGN-OFF REQUIRED
              </span>
              <span className="text-[10px] font-mono text-[var(--cd-status-pending-text)]">
                1h ago
              </span>
            </div>
            <div className="text-xs font-bold text-[var(--cd-text-primary)] group-hover:underline">
              CD-JED-2026-9104
            </div>
            <div className="text-[11px] text-[var(--cd-text-secondary)] line-clamp-2">
              5-Axis CNC Controller (ECCN 2B001.a). Risk score 62. Consignee phonetic similarity match.
            </div>
            <div className="pt-1 flex items-center justify-between text-[11px] font-semibold text-[var(--cd-status-pending-text)]">
              <span>Requires CECO Review</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </div>
          </div>

          {/* Officer Task Checklist */}
          <div className="cd-card p-3 space-y-2.5">
            <div className="text-[11px] font-bold text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'مهام المراجعة النظامية' : 'Daily Compliance Routine'}
            </div>
            <div className="space-y-1.5 text-xs text-[var(--cd-text-secondary)]">
              <label className="flex items-center gap-2">
                <input type="checkbox" defaultChecked className="rounded accent-emerald-500" />
                <span>Verify morning BIS/OFAC delta feed</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" defaultChecked className="rounded accent-emerald-500" />
                <span>Audit high-ECCN Jebel Ali manifests</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="rounded accent-emerald-500" />
                <span>Escalate MTCR dual-use item to CECO</span>
              </label>
            </div>
          </div>
        </div>

        {/* Column 2: Main Active Shipment Stream (6 cols) */}
        <div className="lg:col-span-6 p-4 flex flex-col space-y-3 overflow-y-auto">
          {/* Filter and Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-[var(--cd-bg-surface-raised)] p-1 rounded-lg border border-[var(--cd-border-default)]">
              {(['ALL', 'BLOCKED', 'PENDING', 'APPROVED'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  onClick={() => setFilter(statusKey)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                    filter === statusKey
                      ? 'bg-[var(--cd-accent-primary)] text-white shadow-sm'
                      : 'text-[var(--cd-text-secondary)] hover:text-[var(--cd-text-primary)]'
                  }`}
                >
                  {statusKey === 'ALL'
                    ? lang === 'ar' ? 'الكل (3)' : 'All (3)'
                    : statusKey === 'BLOCKED'
                    ? lang === 'ar' ? 'محظور (1)' : 'Blocked (1)'
                    : statusKey === 'PENDING'
                    ? lang === 'ar' ? 'معلّق (1)' : 'Pending (1)'
                    : lang === 'ar' ? 'موافق عليه (1)' : 'Approved (1)'}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--cd-text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'ar' ? 'بحث برقم الحالة أو الوجهة...' : 'Search ref, port, entity...'}
                className="cd-input ps-8 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* Shipment Case List */}
          <div className="space-y-3 flex-1">
            {filteredCases.map((c) => (
              <div
                key={c.id}
                onClick={() => onSelectCase(c.id)}
                className="cd-card p-4 hover:border-[var(--cd-border-hover)] transition-all cursor-pointer space-y-3"
              >
                {/* Header row: Reference & Badges */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-xs text-[var(--cd-text-primary)]">
                      {c.referenceNo}
                    </span>
                    <span className="text-[10px] text-[var(--cd-text-muted)]">
                      {c.submissionDate}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {c.status === 'BLOCKED' && (
                      <span className="cd-badge cd-badge-blocked">
                        <AlertOctagon className="w-3 h-3" />
                        <span>{t.blocked}</span>
                      </span>
                    )}
                    {c.status === 'PENDING' && (
                      <span className="cd-badge cd-badge-pending">
                        <Clock className="w-3 h-3" />
                        <span>{t.pending}</span>
                      </span>
                    )}
                    {c.status === 'APPROVED' && (
                      <span className="cd-badge cd-badge-approved">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{t.approved}</span>
                      </span>
                    )}

                    <div className="flex items-center gap-1 font-mono text-xs">
                      <span className="text-[var(--cd-text-muted)]">Risk:</span>
                      <span
                        className={`font-bold tabular-nums ${
                          c.riskScore > 75
                            ? 'text-red-400'
                            : c.riskScore > 40
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {c.riskScore}/100
                      </span>
                    </div>
                  </div>
                </div>

                {/* Route & Primary Good */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs border-y border-[var(--cd-border-subtle)] py-2">
                  <div>
                    <div className="text-[10px] uppercase font-bold text-[var(--cd-text-muted)]">
                      {lang === 'ar' ? 'المسار والموانئ' : 'Origin & Destination'}
                    </div>
                    <div className="text-[var(--cd-text-primary)] truncate font-medium">
                      {c.originPort} → {c.destinationPort}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] uppercase font-bold text-[var(--cd-text-muted)]">
                      {lang === 'ar' ? 'المستلم والسلعة الرئيسية' : 'Consignee & Commodity'}
                    </div>
                    <div className="text-[var(--cd-text-primary)] truncate font-medium">
                      {c.parties[1]?.name || 'N/A'}
                    </div>
                  </div>
                </div>

                {/* Line Items & Agent Confidence Footer */}
                <div className="flex items-center justify-between text-xs text-[var(--cd-text-secondary)]">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)]">
                      ECCN: {c.lineItems[0]?.eccn || 'EAR99'}
                    </span>
                    <span>Val: ${(c.lineItems.reduce((acc, i) => acc + i.valueUsd, 0)).toLocaleString()}</span>
                  </div>

                  <div className="flex items-center gap-1 text-[var(--cd-accent-primary)] font-semibold hover:underline">
                    <span>{t.viewDetails}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Column 3: Intelligence & Sanctions Delta Panel (3 cols) */}
        <div className="lg:col-span-3 border-s border-[var(--cd-border-default)] p-4 space-y-4 overflow-y-auto bg-[var(--cd-bg-surface)]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
              {lang === 'ar' ? 'استخبارات الامتثال والقوائم' : 'Intelligence Panel'}
            </h2>
            <button className="text-[var(--cd-text-muted)] hover:text-[var(--cd-text-primary)] transition-colors">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Watchlist Synchronization Status */}
          <div className="cd-card p-3 space-y-2">
            <div className="text-[11px] font-bold text-[var(--cd-text-primary)] flex items-center justify-between">
              <span>Global Sanctions Feed</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            </div>
            <div className="space-y-1.5 text-[11px] font-mono">
              <div className="flex justify-between text-[var(--cd-text-secondary)]">
                <span>BIS Denied Persons:</span>
                <span className="text-[var(--cd-text-primary)]">Synced 8m ago</span>
              </div>
              <div className="flex justify-between text-[var(--cd-text-secondary)]">
                <span>OFAC SDN List:</span>
                <span className="text-[var(--cd-text-primary)]">Synced 12m ago</span>
              </div>
              <div className="flex justify-between text-[var(--cd-text-secondary)]">
                <span>EU Consolidated:</span>
                <span className="text-[var(--cd-text-primary)]">Synced 24m ago</span>
              </div>
              <div className="flex justify-between text-[var(--cd-text-secondary)]">
                <span>UN Security Council:</span>
                <span className="text-[var(--cd-text-primary)]">Synced 1h ago</span>
              </div>
            </div>
          </div>

          {/* 9-Agent Pipeline Status */}
          <div className="cd-card p-3 space-y-2">
            <div className="text-[11px] font-bold text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'حالة وكلاء الذكاء الاصطناعي التسعة' : '9-Agent Pipeline Status'}
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--cd-text-secondary)]">Avg Pipeline Latency:</span>
                <span className="font-mono text-[var(--cd-text-primary)]">1,820 ms</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--cd-text-secondary)]">Auto-Classification Rate:</span>
                <span className="font-mono text-emerald-400 font-bold">96.4%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--cd-text-secondary)]">WORM Ledgers Sealed:</span>
                <span className="font-mono text-[var(--cd-text-primary)]">14,291</span>
              </div>
            </div>
          </div>

          {/* Regional Gulf Advisory Notice */}
          <div className="p-3 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs space-y-1">
            <div className="font-semibold text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'تنبيه إقليمي للخليج: الموانئ الحرة' : 'Gulf Transshipment Advisory'}
            </div>
            <p className="text-[11px] text-[var(--cd-text-muted)] leading-relaxed">
              Heightened screening enforced on re-exports of Category 2 & 6 dual-use goods moving through Jebel Ali and King Abdullah ports.
            </p>
          </div>
        </div>

      </div>
    </div>
  );
};
