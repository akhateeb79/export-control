import React from 'react';
import { Language } from '../../types';
import { getT } from '../../i18n';
import { 
  ArrowLeft, 
  ArrowRight, 
  CheckCircle2, 
  Sparkles, 
  FileText, 
  Eye, 
  Layers,
  Edit2
} from 'lucide-react';

interface CaseIntakeStep2Props {
  lang: Language;
  onBack: () => void;
  onSubmitToPipeline: () => void;
}

export const CaseIntakeStep2Screen: React.FC<CaseIntakeStep2Props> = ({
  lang,
  onBack,
  onSubmitToPipeline,
}) => {
  const t = getT(lang);

  const extractedFields = [
    { labelEn: 'Exporter / Shipper', labelAr: 'المصدّر / الشاحن', value: 'Gulf Advanced Dynamics FZE (Dubai, UAE)', confidence: 99 },
    { labelEn: 'Consignee (Buyer)', labelAr: 'المستلم (المشتري)', value: 'Shenzhen Precision Micro-Optics Corp', confidence: 98 },
    { labelEn: 'Ultimate End-User', labelAr: 'المستخدم النهائي الفعلي', value: 'State Key Laboratory for Optoelectronic Defense', confidence: 94 },
    { labelEn: 'Port of Loading', labelAr: 'ميناء الشحن والتحميل', value: 'Jebel Ali Free Zone, UAE (AEJEA)', confidence: 100 },
    { labelEn: 'Port of Discharge', labelAr: 'ميناء التفريغ والوصول', value: 'Shenzhen Shekou, China (CNSHK)', confidence: 100 },
    { labelEn: 'Total Invoice Value', labelAr: 'القيمة الإجمالية بالفاتورة', value: '$1,800,000 USD', confidence: 99 },
  ];

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* Wizard Header & Stepper */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--cd-accent-subtle)] text-[var(--cd-accent-primary)] font-bold">
                STAGE 2 / 3
              </span>
              <h1 className="text-base font-bold text-[var(--cd-text-primary)]">
                {lang === 'ar' ? 'معالج إدخال الشحنة — الخطوة 2: مراجعة البيانات المستخرجة' : 'Case Intake Wizard — Step 2: Review Extraction'}
              </h1>
            </div>
            <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
              {lang === 'ar'
                ? 'تحقق من دقة الحقول المستخرجة ومطابقتها قبل بدء تسلسل الفحص الرقابي.'
                : 'Review OCR-extracted fields with confidence scores. Verify line items prior to 9-agent execution.'}
            </p>
          </div>

          {/* Stepper */}
          <div className="flex items-center gap-2 text-xs font-mono">
            <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
              <CheckCircle2 className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تم الرفع' : 'Uploaded'}</span>
            </div>
            <span className="text-[var(--cd-border-default)]">——</span>
            <div className="flex items-center gap-1.5 text-[var(--cd-accent-primary)] font-bold">
              <span className="w-5 h-5 rounded-full bg-[var(--cd-accent-primary)] text-white flex items-center justify-center text-[10px]">
                2
              </span>
              <span>{lang === 'ar' ? 'المراجعة' : 'Review'}</span>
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

      {/* Main 2-Column Split: Extracted Fields (Left) vs Document Preview (Right) */}
      <div className="flex-1 max-w-6xl mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left: Extracted Fields & Line Items (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--cd-border-subtle)]">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-400" />
                <h2 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                  {lang === 'ar' ? 'الحقول الرئيسية المستخرجة آلياً' : 'Extracted Manifest Fields'}
                </h2>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-bold">
                AVG CONFIDENCE: 98.2%
              </span>
            </div>

            <div className="space-y-2.5">
              {extractedFields.map((field, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-between text-xs gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-semibold text-[var(--cd-text-muted)] uppercase">
                      {lang === 'ar' ? field.labelAr : field.labelEn}
                    </div>
                    <div className="font-bold text-[var(--cd-text-primary)] truncate mt-0.5">
                      {field.value}
                    </div>
                  </div>

                  {/* Confidence Bar */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-16 h-1.5 rounded-full bg-[var(--cd-border-default)] overflow-hidden">
                      <div
                        className="h-full bg-emerald-400"
                        style={{ width: `${field.confidence}%` }}
                      />
                    </div>
                    <span className="font-mono text-[10px] font-bold text-emerald-400 w-8 text-end">
                      {field.confidence}%
                    </span>
                    <button className="text-[var(--cd-text-muted)] hover:text-[var(--cd-text-primary)]">
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Line Items Table for Multiple Products */}
          <div className="cd-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-[var(--cd-text-primary)] uppercase tracking-wider">
                {lang === 'ar' ? 'بنود البضائع المستخرجة (السلع الحساسة)' : 'Extracted Dual-Use Line Items (2)'}
              </h2>
              <span className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                ECCN Auto-Mapped
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="cd-table">
                <thead>
                  <tr>
                    <th>{lang === 'ar' ? 'البند والوصف' : 'Description'}</th>
                    <th>{lang === 'ar' ? 'ECCN المقترح' : 'ECCN'}</th>
                    <th>{lang === 'ar' ? 'رمز HS' : 'HS Code'}</th>
                    <th>{lang === 'ar' ? 'الكمية' : 'Qty'}</th>
                    <th>{lang === 'ar' ? 'القيمة' : 'Value'}</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  <tr>
                    <td className="font-sans font-medium text-[var(--cd-text-primary)]">
                      Focal Plane Array Sensor (8–12µm)
                    </td>
                    <td className="text-purple-400 font-bold">6A002.a.1</td>
                    <td>9013.80</td>
                    <td>48 units</td>
                    <td className="text-emerald-400 font-bold">$1,420,000</td>
                  </tr>
                  <tr>
                    <td className="font-sans font-medium text-[var(--cd-text-primary)]">
                      Germanium Optical Collimator Lenses
                    </td>
                    <td className="text-purple-400 font-bold">6A004.a.1</td>
                    <td>9001.90</td>
                    <td>96 pcs</td>
                    <td className="text-emerald-400 font-bold">$380,000</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Document Visual Proof / Manifest Inspector (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="cd-card p-4 space-y-3 bg-[var(--cd-bg-surface)]">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--cd-border-subtle)]">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--cd-text-primary)]">
                <FileText className="w-4 h-4 text-blue-400" />
                <span>Commercial Invoice Preview</span>
              </div>
              <span className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                Page 1 of 2
              </span>
            </div>

            {/* Simulated Scanned Invoice Document Mockup */}
            <div className="p-4 rounded bg-[#090D15] border border-[var(--cd-border-default)] font-mono text-[11px] text-[#94A3B8] space-y-3 select-none leading-relaxed">
              <div className="border-b border-[#1E293B] pb-2 text-center text-white font-bold text-xs">
                COMMERCIAL INVOICE · INV-2026-09-8819
              </div>
              <div className="space-y-1">
                <div className="text-emerald-400 bg-emerald-950/30 p-1 rounded border border-emerald-500/20">
                  EXPORTER: GULF ADVANCED DYNAMICS FZE, DUBAI
                </div>
                <div className="text-amber-400 bg-amber-950/30 p-1 rounded border border-amber-500/20">
                  CONSIGNEE: SHENZHEN PRECISION MICRO-OPTICS CORP
                </div>
                <div>DESTINATION: SHEKOU PORT, SHENZHEN, PRC</div>
              </div>
              <div className="border-t border-[#1E293B] pt-2 text-[10px] space-y-1">
                <div>[ITEM 01] CRYOGENIC FPA SENSOR ARRAY · QTY: 48</div>
                <div>[ITEM 02] GERMANIUM COLLIMATOR LENSES · QTY: 96</div>
                <div className="text-white font-bold pt-1">TOTAL AMOUNT: USD 1,800,000.00</div>
              </div>
              <div className="text-[9px] text-[#475569] text-center pt-2">
                ORIGINAL MANIFEST VERIFIED VIA DIGITAL CUSTOMS HASH
              </div>
            </div>

            <div className="text-xs text-[var(--cd-text-muted)] flex items-center justify-between font-mono text-[10px]">
              <span>SHA-256 Digest: e4b9a1f88...</span>
              <span className="text-emerald-400 font-bold">100% Match</span>
            </div>
          </div>

          {/* Wizard Action Footer */}
          <div className="flex items-center justify-between pt-2">
            <button
              onClick={onBack}
              className="cd-btn cd-btn-secondary text-xs flex items-center gap-1.5"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />
              <span>{lang === 'ar' ? 'الرجوع للمستندات' : 'Back to Upload'}</span>
            </button>

            <button
              onClick={onSubmitToPipeline}
              className="cd-btn cd-btn-primary text-xs font-bold px-4 flex items-center gap-1.5"
            >
              <span>{lang === 'ar' ? 'إطلاق فحص الوكلاء التسعة' : 'Launch 9-Agent Screening'}</span>
              <ArrowRight className={`w-3.5 h-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
