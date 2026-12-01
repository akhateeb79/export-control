import React, { useState } from 'react';
import { Language, BafaCriterion } from '../../types';
import { getT } from '../../i18n';
import { mockBafaCriteria } from '../../mockData';
import { 
  Scale, 
  Download, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldAlert, 
  X, 
  ArrowRight,
  FileCheck,
  Building
} from 'lucide-react';

interface BafaIcpScreenProps {
  lang: Language;
}

export const BafaIcpScreen: React.FC<BafaIcpScreenProps> = ({ lang }) => {
  const t = getT(lang);
  const [selectedCriterion, setSelectedCriterion] = useState<BafaCriterion | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const overallScore = Math.round(
    mockBafaCriteria.reduce((acc, c) => acc + (c.score * c.weight) / 100, 0)
  );

  const handleExport = () => {
    setExportFeedback(
      lang === 'ar'
        ? 'تم تجميع وتصدير ملف التدقيق الرسمي لهيئة BAFA الألمانية متضمناً كافة الأدلة.'
        : 'Official German BAFA Regulatory Audit Dossier compiled and exported (PDF/ZIP).'
    );
    setTimeout(() => setExportFeedback(null), 5000);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {exportFeedback && (
        <div className="bg-emerald-950 border-b border-emerald-500/40 text-emerald-300 px-6 py-2.5 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{exportFeedback}</span>
          </div>
          <button onClick={() => setExportFeedback(null)} className="font-mono text-xs">
            DISMISS
          </button>
        </div>
      )}

      {/* Header */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'برنامج الامتثال الداخلي BAFA ICP — مصفوفة المعايير التسعة' : 'BAFA Internal Compliance Programme (ICP) 9-Criteria'}
            </h1>
            <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-mono font-semibold border border-emerald-500/20">
              AUDIT READY
            </span>
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'معايير المكتب الفيدرالي الألماني للشؤون الاقتصادية والرقابة على الصادرات (BAFA) لحماية الشركة ومسؤوليها.'
              : 'German Federal Office for Economic Affairs and Export Control statutory benchmarks mitigating §130 OWiG liability.'}
          </p>
        </div>

        <button
          onClick={handleExport}
          className="cd-btn cd-btn-primary text-xs flex items-center gap-2"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'تصدير ملف التدقيق الرسمي لـ BAFA' : 'Export Official BAFA Dossier (PDF)'}</span>
        </button>
      </div>

      {/* Top Program Health Banner & SVG Radar Visualization */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        <div className="md:col-span-8 space-y-2">
          <div className="text-xs uppercase font-bold text-[var(--cd-text-muted)] tracking-wider">
            {lang === 'ar' ? 'المؤشر الإجمالي لجاهزية برنامج الامتثال' : 'Cumulative ICP Programme Health Index'}
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-4xl font-extrabold font-mono text-emerald-400 tabular-nums">
              {overallScore}
            </span>
            <span className="text-sm text-[var(--cd-text-muted)] font-mono">
              / 100 BAFA Standard Rating
            </span>
          </div>
          <p className="text-xs text-[var(--cd-text-secondary)] leading-relaxed max-w-2xl">
            {lang === 'ar'
              ? 'يستوفي برنامج الامتثال المعتمد 8 من أصل 9 معايير رئيسية. الفجوة الحرجة المتبقية تتعلق بالعناية الواجبة للوسطاء في منطقة الخليج (المعيار 9)، وتستلزم استكمال التحقق من المستفيد النهائي.'
              : 'Current program meets statutory defense threshold across 8 of 9 pillars. The primary outstanding regulatory gap is Criterion 09 (Third-Party Due Diligence for Gulf transit forwarders).'}
          </p>
        </div>

        {/* Simplified Vector Radar Ring Representation */}
        <div className="md:col-span-4 flex items-center justify-center">
          <div className="relative w-36 h-36 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
              <circle
                cx="50"
                cy="50"
                r="40"
                fill="transparent"
                stroke="var(--cd-border-default)"
                strokeWidth="8"
              />
              <circle
                cx="50"
                cy="50"
                r="40"
                fill="transparent"
                stroke="#10B981"
                strokeWidth="8"
                strokeDasharray="251.2"
                strokeDashoffset={251.2 * (1 - overallScore / 100)}
                strokeLinecap="round"
              />
            </svg>
            <div className="absolute flex flex-col items-center">
              <span className="text-xl font-bold font-mono text-[var(--cd-text-primary)]">
                {overallScore}%
              </span>
              <span className="text-[9px] uppercase font-bold text-emerald-400">
                COMPLIANT
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 3x3 Grid of 9 BAFA Criteria Cards */}
      <div className="flex-1 p-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {mockBafaCriteria.map((crit) => (
            <div
              key={crit.id}
              onClick={() => setSelectedCriterion(crit)}
              className="cd-card p-4 hover:border-[var(--cd-border-hover)] transition-all cursor-pointer flex flex-col justify-between space-y-3 group"
            >
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-[var(--cd-border-subtle)]">
                  <span className="font-mono text-xs font-bold text-[var(--cd-accent-primary)]">
                    CRITERION {crit.number}
                  </span>
                  <div className="flex items-center gap-1.5 font-mono text-xs font-bold">
                    <span
                      className={
                        crit.score >= 85
                          ? 'text-emerald-400'
                          : crit.score >= 70
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }
                    >
                      {crit.score}%
                    </span>
                    {crit.score >= 85 ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    )}
                  </div>
                </div>

                <h3 className="text-xs font-bold text-[var(--cd-text-primary)] mt-2 group-hover:text-[var(--cd-accent-primary)] transition-colors">
                  {lang === 'ar' ? crit.titleAr : crit.titleEn}
                </h3>

                <p className="text-[11px] text-[var(--cd-text-secondary)] mt-1.5 line-clamp-3 leading-relaxed">
                  {lang === 'ar' ? crit.gapAr : crit.gapEn}
                </p>
              </div>

              <div className="pt-2 border-t border-[var(--cd-border-subtle)] flex items-center justify-between text-[10px] text-[var(--cd-text-muted)]">
                <span className="truncate">{crit.status}</span>
                <span className="text-[var(--cd-accent-primary)] font-semibold flex items-center gap-1">
                  <span>{lang === 'ar' ? 'فحص التفاصيل' : 'Inspect'}</span>
                  <ArrowRight className="w-3 h-3" />
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Detail Inspection Modal for Criterion */}
      {selectedCriterion && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="cd-card bg-[var(--cd-bg-surface)] border border-[var(--cd-border-default)] w-full max-w-lg p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--cd-border-subtle)] pb-3">
              <div>
                <span className="font-mono text-xs font-bold text-[var(--cd-accent-primary)]">
                  BAFA CRITERION {selectedCriterion.number}
                </span>
                <h3 className="text-sm font-bold text-[var(--cd-text-primary)] mt-0.5">
                  {lang === 'ar' ? selectedCriterion.titleAr : selectedCriterion.titleEn}
                </h3>
              </div>
              <button
                onClick={() => setSelectedCriterion(null)}
                className="text-[var(--cd-text-muted)] hover:text-[var(--cd-text-primary)] p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="font-bold text-[var(--cd-text-muted)] uppercase text-[10px]">
                  {lang === 'ar' ? 'التقييم الحالي والفجوة التشغيلية' : 'Audit Findings & Statutory Gaps'}
                </div>
                <div className="text-[var(--cd-text-primary)] mt-1 p-2.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)]">
                  {lang === 'ar' ? selectedCriterion.gapAr : selectedCriterion.gapEn}
                </div>
              </div>

              <div>
                <div className="font-bold text-[var(--cd-text-muted)] uppercase text-[10px]">
                  {lang === 'ar' ? 'الإجراء التصحيحي المطلوب لـ BAFA' : 'Remediation Action Required for BAFA Audit'}
                </div>
                <div className="text-emerald-400 mt-1 p-2.5 rounded bg-emerald-950/20 border border-emerald-500/30">
                  {lang === 'ar' ? selectedCriterion.remedyActionAr : selectedCriterion.remedyActionEn}
                </div>
              </div>

              <div>
                <div className="font-bold text-[var(--cd-text-muted)] uppercase text-[10px]">
                  {lang === 'ar' ? 'مستوى مسؤولية CECO الشخصية' : 'CECO Personal Criminal Liability Exposure'}
                </div>
                <div className="text-rose-400 mt-1 p-2.5 rounded bg-rose-950/20 border border-rose-500/30 font-semibold">
                  {lang === 'ar' ? selectedCriterion.cecoExposureAr : selectedCriterion.cecoExposureEn}
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setSelectedCriterion(null)}
                className="cd-btn cd-btn-secondary text-xs"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close Details'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
