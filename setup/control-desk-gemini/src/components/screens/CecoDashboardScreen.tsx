import React from 'react';
import { Language } from '../../types';
import { getT } from '../../i18n';
import { mockCases, mockBafaCriteria } from '../../mockData';
import { 
  ShieldAlert, 
  Scale, 
  AlertTriangle, 
  FileCheck2, 
  ArrowRight, 
  Lock, 
  FileText,
  Building,
  CheckCircle,
  ExternalLink
} from 'lucide-react';

interface CecoDashboardScreenProps {
  lang: Language;
  onSelectCase: (caseId: string) => void;
  onNavigateToBafa: () => void;
  onNavigateToRegister: () => void;
}

export const CecoDashboardScreen: React.FC<CecoDashboardScreenProps> = ({
  lang,
  onSelectCase,
  onNavigateToBafa,
  onNavigateToRegister,
}) => {
  const t = getT(lang);

  // High exposure cases
  const highRiskCases = mockCases.filter(c => c.cecoPersonalLiabilityFlag);

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* High-Stakes Personal Liability Warning Banner */}
      <div className="border-b border-[var(--cd-status-ceco-border)] bg-[var(--cd-status-ceco-bg)] px-6 py-3 flex items-center justify-between text-xs text-[var(--cd-status-ceco-text)] flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 animate-pulse text-[var(--cd-status-ceco-text)]" />
          <span className="font-bold">
            {t.cecoLiabilityBanner}
          </span>
        </div>
        <div className="font-mono text-[11px] font-semibold bg-rose-950/40 px-2 py-0.5 rounded border border-[var(--cd-status-ceco-border)]">
          §18/19 AWG PERSONAL LIABILITY ENGAGED
        </div>
      </div>

      {/* Page Header */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'مقصورة قيادة مسؤول الرقابة التنفيذي (CECO)' : 'Chief Export Control Officer (CECO) Cockpit'}
            </h1>
            <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--cd-status-ceco-bg)] text-[var(--cd-status-ceco-text)] border border-[var(--cd-status-ceco-border)] font-mono font-semibold">
              EXECUTIVE SIGNATORY
            </span>
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'مراقبة الامتثال الشامل وإدارة المسؤولية الجنائية الشخصية والبت في الصفقات الحساسة لبرنامج BAFA.'
              : 'Enterprise programme governance, statutory personal liability management, and high-stakes export authorisations.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onNavigateToBafa}
            className="cd-btn cd-btn-secondary text-xs flex items-center gap-1.5"
          >
            <Scale className="w-3.5 h-3.5 text-blue-400" />
            <span>{lang === 'ar' ? 'مصفوفة BAFA ICP' : 'BAFA ICP Matrix (88/100)'}</span>
          </button>
          <button
            onClick={onNavigateToRegister}
            className="cd-btn cd-btn-primary text-xs"
          >
            {lang === 'ar' ? 'سجل الحالات العام' : 'Master Case Register'}
          </button>
        </div>
      </div>

      {/* CECO Exposure Summary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)]">
        <div className="p-4 border-e border-[var(--cd-border-subtle)] bg-[var(--cd-status-ceco-bg)]/20">
          <div className="text-[11px] font-semibold text-[var(--cd-status-ceco-text)] uppercase tracking-wider flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'المسؤولية الجنائية الشخصية' : 'Personal Legal Exposure'}</span>
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-status-ceco-text)] mt-1 tabular-nums">
            ACTIVE
          </div>
          <div className="text-[10px] text-[var(--cd-status-ceco-text)]/80 mt-0.5">
            3 transactions require manual cryptographic sign-off
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'مؤشر صحة برنامج BAFA ICP' : 'BAFA ICP Programme Health'}
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400 mt-1 tabular-nums flex items-baseline gap-1">
            <span>88</span>
            <span className="text-xs text-[var(--cd-text-muted)]">/ 100</span>
          </div>
          <div className="text-[10px] text-emerald-400/80 mt-0.5">
            German Regulator Audit-Ready Status
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'قيمة الصادرات الحساسة قيد التدقيق' : 'Controlled Export Value in Queue'}
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-text-primary)] mt-1 tabular-nums">
            $2.48M
          </div>
          <div className="text-[10px] text-[var(--cd-text-muted)] mt-0.5">
            ECCN Cat 2 & 6 Dual-Use items
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'فجوات الامتثال الحرجة' : 'Critical ICP Gaps'}
          </div>
          <div className="text-2xl font-bold font-mono text-amber-400 mt-1 tabular-nums">
            1
          </div>
          <div className="text-[10px] text-amber-400/80 mt-0.5">
            Criterion 9: Forwarder UBO verification required
          </div>
        </div>
      </div>

      {/* Main Content Layout: High Liability Sign-Off Queue & BAFA ICP Summary */}
      <div className="flex-1 p-6 space-y-6">
        
        {/* Section 1: Transactions Requiring CECO Cryptographic Sign-Off */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[var(--cd-text-primary)] flex items-center gap-2">
                <span>{lang === 'ar' ? 'معاملات تستوجب توقيعك الشخصي فوراً' : 'Urgent Cases Mandating CECO Personal Determination'}</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[var(--cd-status-ceco-bg)] text-[var(--cd-status-ceco-text)]">
                  3 MANDATES
                </span>
              </h2>
              <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
                {lang === 'ar'
                  ? 'أي تصدير غير مصرح به لهذه السلع يورث مسؤولية جنائية بموجب المادتين 18 و19 من قانون AWG الألماني.'
                  : 'Statutory threshold exceeded: Automated clearance halted; requires personal officer attestation under German criminal law.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {highRiskCases.map((c) => (
              <div
                key={c.id}
                onClick={() => onSelectCase(c.id)}
                className="cd-card p-4 border border-[var(--cd-border-default)] hover:border-rose-500/50 transition-all cursor-pointer space-y-3 bg-[var(--cd-bg-surface)]"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-xs text-[var(--cd-text-primary)]">
                      {c.referenceNo}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-400 font-mono font-bold border border-rose-500/20">
                      RISK {c.riskScore}/100
                    </span>
                  </div>
                  <span className="text-[10px] text-[var(--cd-text-muted)] font-mono">
                    {c.submissionDate}
                  </span>
                </div>

                <div className="text-xs text-[var(--cd-text-secondary)] space-y-1">
                  <div>
                    <span className="text-[var(--cd-text-muted)] font-semibold">Route: </span>
                    {c.originPort} → {c.destinationPort}
                  </div>
                  <div>
                    <span className="text-[var(--cd-text-muted)] font-semibold">Consignee: </span>
                    {c.parties[1]?.name}
                  </div>
                  <div>
                    <span className="text-[var(--cd-text-muted)] font-semibold">Controlled Item: </span>
                    {c.lineItems[0]?.description} ({c.lineItems[0]?.eccn})
                  </div>
                </div>

                <div className="p-2.5 rounded bg-[var(--cd-status-ceco-bg)] border border-[var(--cd-status-ceco-border)] text-[11px] text-[var(--cd-status-ceco-text)] leading-snug">
                  {c.regulatoryNotes}
                </div>

                <div className="pt-2 flex items-center justify-between border-t border-[var(--cd-border-subtle)] text-xs">
                  <span className="text-[11px] text-[var(--cd-text-muted)]">
                    Audit WORM Sealed · 9-Agent Dossier Ready
                  </span>
                  <span className="cd-btn cd-btn-ceco text-xs py-1 px-2.5">
                    {lang === 'ar' ? 'مراجعة وتوقيع القرار' : 'Review & Sign Determination'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Section 2: BAFA 9-Criteria ICP Snapshot */}
        <div className="cd-card p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--cd-text-primary)]">
                {lang === 'ar' ? 'لوحة المتابعة السريعة لمعايير BAFA ICP التسعة' : 'BAFA Internal Compliance Programme (ICP) 9-Criteria Status'}
              </h3>
              <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
                Federal Office for Economic Affairs and Export Control (Germany) statutory compliance benchmarks.
              </p>
            </div>
            <button
              onClick={onNavigateToBafa}
              className="text-xs text-[var(--cd-accent-primary)] font-semibold hover:underline flex items-center gap-1"
            >
              <span>{lang === 'ar' ? 'عرض مصفوفة المعايير التفصيلية' : 'View Full 9-Criteria Matrix & Radar'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {mockBafaCriteria.slice(0, 3).map((crit) => (
              <div key={crit.id} className="p-3 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-[var(--cd-text-muted)]">
                    Criterion {crit.number}
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {crit.score}%
                  </span>
                </div>
                <div className="text-xs font-bold text-[var(--cd-text-primary)] truncate">
                  {lang === 'ar' ? crit.titleAr : crit.titleEn}
                </div>
                <div className="text-[11px] text-[var(--cd-text-muted)] line-clamp-2">
                  {lang === 'ar' ? crit.gapAr : crit.gapEn}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Section 3: Statutory Board Filings & Voluntary Self-Disclosure */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Building className="w-4 h-4 text-blue-400" />
              <h4 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                {lang === 'ar' ? 'تقارير مجلس الإدارة والحوكمة' : 'Board of Directors Quarterly Reporting'}
              </h4>
            </div>
            <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
              Automated compilation of dual-use transit volumes, blocked transactions, and supervisory diligence records for annual audit certification under §130 OWiG.
            </p>
            <button className="cd-btn cd-btn-secondary text-xs">
              <FileText className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'توليد ملف الإفصاح المعتمد' : 'Export Executive Compliance Pack (PDF)'}</span>
            </button>
          </div>

          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" />
              <h4 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                {lang === 'ar' ? 'الأرشيف القانوني غير القابل للتعديل (WORM)' : 'Cryptographic Regulatory Vault'}
              </h4>
            </div>
            <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
              All 14,291 past case determinations anchored to tamper-proof Write-Once-Read-Many storage per §8 AWV mandatory 10-year retention covenants.
            </p>
            <div className="flex items-center gap-2 text-xs font-mono text-emerald-400">
              <CheckCircle className="w-3.5 h-3.5" />
              <span>Tamper Resistance Verified · Root Hash #7921a</span>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
