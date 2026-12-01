import React, { useState } from 'react';
import { Language } from '../../types';
import { getT } from '../../i18n';
import { 
  UploadCloud, 
  FileCheck2, 
  FileText, 
  ArrowRight, 
  ArrowLeft, 
  AlertCircle,
  ShieldCheck,
  CheckCircle2
} from 'lucide-react';

interface CaseIntakeStep1Props {
  lang: Language;
  onNext: () => void;
  onCancel: () => void;
}

export const CaseIntakeStep1Screen: React.FC<CaseIntakeStep1Props> = ({
  lang,
  onNext,
  onCancel,
}) => {
  const t = getT(lang);

  const [filesUploaded, setFilesUploaded] = useState<{ [key: string]: boolean }>({
    invoice: true,
    packingList: true,
    billOfLading: true,
    euc: true,
  });

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* Wizard Header & Stepper */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--cd-accent-subtle)] text-[var(--cd-accent-primary)] font-bold">
                STAGE 1 / 3
              </span>
              <h1 className="text-base font-bold text-[var(--cd-text-primary)]">
                {lang === 'ar' ? 'معالج إدخال الشحنة — الخطوة 1: رفع مستندات الشحنة' : 'Case Intake Wizard — Step 1: Document Upload'}
              </h1>
            </div>
            <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
              {lang === 'ar'
                ? 'الاستخراج الآلي عبر وكيل استخبارات المستندات هو المسار الأساسي المعتمد.'
                : 'Automated 9-agent OCR extraction is the mandatory primary path. Reconciles 4 manifest records.'}
            </p>
          </div>

          {/* Step Progress Indicators */}
          <div className="flex items-center gap-2 text-xs font-mono">
            <div className="flex items-center gap-1.5 text-[var(--cd-accent-primary)] font-bold">
              <span className="w-5 h-5 rounded-full bg-[var(--cd-accent-primary)] text-white flex items-center justify-center text-[10px]">
                1
              </span>
              <span>{lang === 'ar' ? 'المستندات' : 'Upload'}</span>
            </div>
            <span className="text-[var(--cd-border-default)]">——</span>
            <div className="flex items-center gap-1.5 text-[var(--cd-text-muted)]">
              <span className="w-5 h-5 rounded-full bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-center text-[10px]">
                2
              </span>
              <span>{lang === 'ar' ? 'التحقق' : 'Review'}</span>
            </div>
            <span className="text-[var(--cd-border-default)]">——</span>
            <div className="flex items-center gap-1.5 text-[var(--cd-text-muted)]">
              <span className="w-5 h-5 rounded-full bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-center text-[10px]">
                3
              </span>
              <span>{lang === 'ar' ? 'الفحص' : 'Screening'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Form Content */}
      <div className="flex-1 max-w-4xl mx-auto w-full p-6 space-y-6">
        
        {/* Document Drop Zone */}
        <div className="cd-card p-8 border-2 border-dashed border-[var(--cd-border-hover)] hover:border-[var(--cd-accent-primary)] transition-all bg-[var(--cd-bg-surface)] text-center space-y-3 cursor-pointer">
          <div className="w-12 h-12 rounded-full bg-[var(--cd-accent-subtle)] text-[var(--cd-accent-primary)] flex items-center justify-center mx-auto">
            <UploadCloud className="w-6 h-6" />
          </div>
          <div>
            <div className="text-sm font-bold text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'اسحب وأفلت ملفات الشحنة هنا، أو انقر للاختيار' : 'Drag & drop customs dossiers or click to browse'}
            </div>
            <p className="text-xs text-[var(--cd-text-muted)] mt-1">
              Supports searchable PDF, TIFF, scanned manifests up to 50MB per file.
            </p>
          </div>
          <div className="inline-block text-[10px] font-mono text-[var(--cd-text-muted)] bg-[var(--cd-bg-surface-raised)] px-2.5 py-1 rounded">
            Agent 1 (DocIntel) will automatically cross-reference items in 350ms
          </div>
        </div>

        {/* 4 Document Type Checklist */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
              {lang === 'ar' ? 'قائمة التحقق للمستندات القانونية الإلزامية (4)' : 'Mandatory Document Dossier Checklist (4)'}
            </h2>
            <span className="text-xs text-emerald-400 font-mono font-bold">
              4/4 UPLOADED
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* 1. Commercial Invoice */}
            <div className="p-3.5 rounded-lg bg-[var(--cd-bg-surface)] border border-[var(--cd-border-default)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <FileCheck2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[var(--cd-text-primary)]">
                    {lang === 'ar' ? '1. الفاتورة التجارية (Commercial Invoice)' : '1. Commercial Invoice (CI)'}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                    INV-2026-09-8819.pdf · 2.4 MB
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                READY
              </span>
            </div>

            {/* 2. Packing List */}
            <div className="p-3.5 rounded-lg bg-[var(--cd-bg-surface)] border border-[var(--cd-border-default)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <FileCheck2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[var(--cd-text-primary)]">
                    {lang === 'ar' ? '2. قائمة التعبئة (Packing List)' : '2. Packing List (PKL)'}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                    PKL-8819-A.pdf · 1.1 MB
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                READY
              </span>
            </div>

            {/* 3. Bill of Lading */}
            <div className="p-3.5 rounded-lg bg-[var(--cd-bg-surface)] border border-[var(--cd-border-default)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <FileCheck2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[var(--cd-text-primary)]">
                    {lang === 'ar' ? '3. بوليصة الشحن (Bill of Lading / AWB)' : '3. Bill of Lading / Sea Waybill'}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                    BL-MAEU-99214012.pdf · 1.8 MB
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                READY
              </span>
            </div>

            {/* 4. End-User Certificate (EUC) */}
            <div className="p-3.5 rounded-lg bg-[var(--cd-bg-surface)] border border-[var(--cd-border-default)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <FileCheck2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[var(--cd-text-primary)]">
                    {lang === 'ar' ? '4. تعهد المستخدم النهائي (EUC Undertaking)' : '4. End-User Certificate (EUC)'}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                    EUC-SZ-2026.pdf · 850 KB
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                READY
              </span>
            </div>
          </div>
        </div>

        {/* Manual Fallback Option Accordion */}
        <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs space-y-2">
          <div className="font-semibold text-[var(--cd-text-secondary)]">
            {lang === 'ar' ? 'هل تود إدخال البيانات يدوياً كخيار بديل؟' : 'Need manual data entry fallback?'}
          </div>
          <p className="text-[11px] text-[var(--cd-text-muted)] leading-relaxed">
            Manual entry is retained for rare exceptions where customs declarations are physical carbon copy. However, AI document extraction guarantees complete manifest integrity for BAFA audits.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center justify-between pt-4 border-t border-[var(--cd-border-subtle)]">
          <button
            onClick={onCancel}
            className="cd-btn cd-btn-ghost text-xs"
          >
            {lang === 'ar' ? 'إلغاء والعودة' : 'Cancel Intake'}
          </button>

          <button
            onClick={onNext}
            className="cd-btn cd-btn-primary text-xs font-semibold px-5"
          >
            <span>{lang === 'ar' ? 'متابعة إلى مراجعة الاستخراج' : 'Proceed to Review Extraction'}</span>
            <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />
          </button>
        </div>

      </div>
    </div>
  );
};
