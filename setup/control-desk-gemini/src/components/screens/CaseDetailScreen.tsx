import React, { useState } from 'react';
import { Language, ShipmentCase, UserRole } from '../../types';
import { getT } from '../../i18n';
import { mockCases } from '../../mockData';
import { 
  AlertOctagon, 
  CheckCircle2, 
  Clock, 
  FileText, 
  ShieldAlert, 
  ArrowLeft, 
  Download, 
  Fingerprint, 
  Building, 
  ChevronRight,
  Sparkles,
  Lock,
  Layers,
  FileCheck
} from 'lucide-react';

interface CaseDetailScreenProps {
  caseId: string;
  lang: Language;
  role: UserRole;
  onBack: () => void;
  onNavigateToLiveMonitor: () => void;
}

export const CaseDetailScreen: React.FC<CaseDetailScreenProps> = ({
  caseId,
  lang,
  role,
  onBack,
  onNavigateToLiveMonitor,
}) => {
  const t = getT(lang);
  const activeCase = mockCases.find((c) => c.id === caseId) || mockCases[0];

  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);
  const [selectedAgentIndex, setSelectedAgentIndex] = useState<number>(1); // Default to Sanctions Screening

  const handleAction = (actionType: 'APPROVE' | 'BLOCK' | 'ESCALATE') => {
    if (actionType === 'APPROVE') {
      setDecisionFeedback(
        lang === 'ar'
          ? 'تم اعتماد الإفراج الجمركي وختم السجل التشفيري WORM رقم #9921c'
          : 'Clearance approved. Sealed with immutable WORM signature #9921c.'
      );
    } else if (actionType === 'BLOCK') {
      setDecisionFeedback(
        lang === 'ar'
          ? 'تم إصدار أمر حظر تصدير رسمي وإخطار سلطات الموانئ فوراً.'
          : 'Formal stop order dispatched to port customs. Denial registered.'
      );
    } else {
      setDecisionFeedback(
        lang === 'ar'
          ? 'تم تصعيد الملف إلى قائمة انتظار توقيع مسؤول CECO التنفيذي.'
          : 'Case escalated to CECO personal liability queue.'
      );
    }
    setTimeout(() => setDecisionFeedback(null), 5000);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* Toast Feedback Banner */}
      {decisionFeedback && (
        <div className="bg-emerald-950 border-b border-emerald-500/40 text-emerald-300 px-6 py-2.5 text-xs flex items-center justify-between animate-fadeIn z-50">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold">{decisionFeedback}</span>
          </div>
          <button
            onClick={() => setDecisionFeedback(null)}
            className="text-emerald-400 hover:text-emerald-200 text-xs font-mono"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Top Breadcrumb & Navigation Bar */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-3 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={onBack}
            className="text-[var(--cd-text-muted)] hover:text-[var(--cd-text-primary)] flex items-center gap-1 cursor-pointer font-medium"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${lang === 'ar' ? 'rotate-180' : ''}`} />
            <span>{lang === 'ar' ? 'العودة للقائمة' : 'Cases'}</span>
          </button>
          <span className="text-[var(--cd-border-default)]">/</span>
          <span className="font-mono font-bold text-[var(--cd-text-primary)]">
            {activeCase.referenceNo}
          </span>
          <span className="text-[var(--cd-border-default)]">/</span>
          <span className="text-[var(--cd-text-muted)]">
            {activeCase.destinationCountry}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onNavigateToLiveMonitor}
            className="cd-btn cd-btn-secondary text-xs py-1 px-2.5"
          >
            <span>{lang === 'ar' ? 'عرض المراقب المباشر' : 'Live Monitor View'}</span>
          </button>
          <button className="cd-btn cd-btn-secondary text-xs py-1 px-2.5">
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportReport}</span>
          </button>
        </div>
      </div>

      {/* Case Header Summary */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-bold font-mono tracking-tight text-[var(--cd-text-primary)]">
              {activeCase.referenceNo}
            </h1>
            {activeCase.status === 'BLOCKED' && (
              <span className="cd-badge cd-badge-blocked">
                <AlertOctagon className="w-3 h-3" />
                <span>{t.blocked}</span>
              </span>
            )}
            {activeCase.status === 'PENDING' && (
              <span className="cd-badge cd-badge-pending">
                <Clock className="w-3 h-3" />
                <span>{t.pending}</span>
              </span>
            )}
            {activeCase.status === 'APPROVED' && (
              <span className="cd-badge cd-badge-approved">
                <CheckCircle2 className="w-3 h-3" />
                <span>{t.approved}</span>
              </span>
            )}
            {activeCase.cecoPersonalLiabilityFlag && (
              <span className="cd-badge cd-badge-ceco">
                <ShieldAlert className="w-3 h-3" />
                <span>§18/19 AWG Exposure</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-1 font-mono">
            {activeCase.originPort} → {activeCase.destinationPort} · Submitted {activeCase.submissionDate}
          </p>
        </div>

        {/* Risk Score Pill Lockup */}
        <div className="flex items-center gap-4 bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] px-4 py-2 rounded-lg">
          <div>
            <div className="text-[10px] uppercase font-bold text-[var(--cd-text-muted)]">
              {t.riskScore}
            </div>
            <div className="text-xs font-bold text-[var(--cd-text-primary)]">
              {activeCase.riskLevel} EXPOSURE
            </div>
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              activeCase.riskScore > 75
                ? 'text-red-400'
                : activeCase.riskScore > 40
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            {activeCase.riskScore}/100
          </div>
        </div>
      </div>

      {/* 3-Column Master Work Surface */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        
        {/* Column 1: Facts & Parties (3 cols) */}
        <div className="lg:col-span-3 border-e border-[var(--cd-border-default)] p-4 space-y-4 overflow-y-auto bg-[var(--cd-bg-surface)]">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)] mb-3">
              {lang === 'ar' ? 'الأطراف المعتمدة بالبيان' : 'Declared Parties'}
            </h2>
            <div className="space-y-3">
              {activeCase.parties.map((party, pIdx) => (
                <div
                  key={pIdx}
                  className={`p-3 rounded-lg border text-xs space-y-1 ${
                    party.screeningMatch === 'BLOCKED_ENTITY'
                      ? 'border-[var(--cd-status-blocked-border)] bg-[var(--cd-status-blocked-bg)] text-[var(--cd-status-blocked-text)]'
                      : party.screeningMatch === 'WATCHLIST_HIT'
                      ? 'border-[var(--cd-status-pending-border)] bg-[var(--cd-status-pending-bg)] text-[var(--cd-status-pending-text)]'
                      : 'border-[var(--cd-border-default)] bg-[var(--cd-bg-surface-raised)] text-[var(--cd-text-primary)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase font-bold">
                    <span>{lang === 'ar' ? party.roleAr : party.role}</span>
                    <span className="font-semibold">
                      {party.screeningMatch === 'BLOCKED_ENTITY'
                        ? 'DENIED ENTITY'
                        : party.screeningMatch === 'WATCHLIST_HIT'
                        ? 'WATCHLIST MATCH'
                        : 'VERIFIED CLEAR'}
                    </span>
                  </div>
                  <div className="font-bold text-xs">{party.name}</div>
                  <div className="text-[11px] opacity-80">{party.address}</div>
                  {party.screeningDetails && (
                    <div className="pt-1 text-[10px] font-semibold text-red-400">
                      ⚠ {party.screeningDetails}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Controlled Line Items */}
          <div className="border-t border-[var(--cd-border-subtle)] pt-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)] mb-2">
              {lang === 'ar' ? 'السلع الخاضعة للرقابة' : 'Controlled Items'}
            </h2>
            <div className="space-y-2">
              {activeCase.lineItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs space-y-1 font-mono"
                >
                  <div className="flex justify-between font-bold text-[var(--cd-accent-primary)]">
                    <span>ECCN: {item.eccn}</span>
                    <span className="text-[var(--cd-text-primary)]">${item.valueUsd.toLocaleString()}</span>
                  </div>
                  <div className="text-[var(--cd-text-primary)] font-sans text-xs">
                    {lang === 'ar' ? item.descriptionAr : item.description}
                  </div>
                  <div className="text-[10px] text-[var(--cd-text-muted)]">
                    HS: {item.hsCode} · Qty: {item.quantity} {item.unit}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Manifest Documents Verified */}
          <div className="border-t border-[var(--cd-border-subtle)] pt-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)] mb-2">
              {lang === 'ar' ? 'المستندات المستخرجة' : 'Extracted Documents'}
            </h2>
            <div className="space-y-1.5 text-xs">
              {activeCase.documents.map((doc, dIdx) => (
                <div
                  key={dIdx}
                  className="p-2 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2 truncate">
                    <FileText className="w-3.5 h-3.5 text-[var(--cd-text-muted)] shrink-0" />
                    <span className="truncate font-mono text-[11px] text-[var(--cd-text-primary)]">
                      {doc.fileName}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold ${
                      doc.verified ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {doc.verified ? '100%' : `${doc.confidence}%`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Column 2: 9-Agent Sequential Pipeline Inspection (6 cols) */}
        <div className="lg:col-span-6 p-4 space-y-4 overflow-y-auto">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
                {lang === 'ar' ? 'نتائج وكلاء الذكاء الاصطناعي التسعة بالتسلسل' : '9-Agent Sequential Pipeline Inspection'}
              </h2>
              <p className="text-[11px] text-[var(--cd-text-muted)]">
                Cryptographic audit trail executed in strict sequential validation order.
              </p>
            </div>
            <span className="font-mono text-xs text-[var(--cd-text-muted)]">
              9/9 Executed
            </span>
          </div>

          {/* Agent Sequential Cards */}
          <div className="space-y-3">
            {activeCase.agents.map((agent, index) => {
              const isSelected = selectedAgentIndex === index;
              return (
                <div
                  key={agent.id}
                  onClick={() => setSelectedAgentIndex(index)}
                  className={`cd-card p-3.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[var(--cd-accent-primary)] ring-1 ring-[var(--cd-accent-primary)]/40'
                      : 'hover:border-[var(--cd-border-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-center font-mono text-[10px] font-bold text-[var(--cd-text-muted)]">
                        {agent.id}
                      </span>
                      <span className="font-bold text-xs text-[var(--cd-text-primary)]">
                        {lang === 'ar' ? agent.nameAr : agent.nameEn}
                      </span>
                      <span className="text-[10px] text-[var(--cd-text-muted)] font-mono">
                        {agent.latencyMs}ms
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-[var(--cd-text-muted)]">
                        Confidence:
                      </span>
                      <span
                        className={`text-xs font-mono font-bold ${
                          agent.confidenceScore >= 95
                            ? 'text-emerald-400'
                            : agent.confidenceScore >= 80
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }`}
                      >
                        {agent.confidenceScore}%
                      </span>
                      {agent.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : agent.status === 'failed' ? (
                        <AlertOctagon className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                      )}
                    </div>
                  </div>

                  {/* Agent Summary Prose */}
                  <div className="text-xs text-[var(--cd-text-secondary)] mt-2 leading-relaxed">
                    {lang === 'ar' ? agent.summaryAr : agent.summaryEn}
                  </div>

                  {/* Expandable findings when selected */}
                  {isSelected && (
                    <div className="mt-3 pt-3 border-t border-[var(--cd-border-subtle)] space-y-1.5 bg-[var(--cd-bg-surface-raised)]/40 p-2.5 rounded">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
                        Detailed Inference Findings:
                      </div>
                      <ul className="text-xs space-y-1 text-[var(--cd-text-primary)]">
                        {agent.findings.map((f, fIdx) => (
                          <li key={fIdx} className="flex items-center gap-1.5 text-[11px]">
                            <span className="w-1 h-1 rounded-full bg-[var(--cd-accent-primary)] shrink-0" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Column 3: Legal Decision & Action Panel (3 cols) */}
        <div className="lg:col-span-3 border-s border-[var(--cd-border-default)] p-4 space-y-4 overflow-y-auto bg-[var(--cd-bg-surface)]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
              {t.decision}
            </h2>
            <span className="text-[10px] font-mono text-[var(--cd-text-muted)]">
              OFFICER DISCRETION
            </span>
          </div>

          {/* CECO Criminal Liability Callout */}
          {activeCase.cecoPersonalLiabilityFlag && (
            <div className="p-3 rounded-lg bg-[var(--cd-status-ceco-bg)] border border-[var(--cd-status-ceco-border)] text-xs text-[var(--cd-status-ceco-text)] space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <AlertOctagon className="w-4 h-4 shrink-0" />
                <span>§18/19 AWG Legal Warning</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                {t.cecoLiabilityAlert}
              </p>
            </div>
          )}

          {/* Decision Actions */}
          <div className="space-y-2">
            <button
              onClick={() => handleAction('BLOCK')}
              className="w-full cd-btn cd-btn-destructive py-2 text-xs font-bold justify-center"
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              <span>{t.blockShipment}</span>
            </button>

            <button
              onClick={() => handleAction('ESCALATE')}
              className="w-full cd-btn cd-btn-secondary py-2 text-xs font-semibold justify-center"
            >
              <span>{t.escalateCeco}</span>
            </button>

            <button
              onClick={() => handleAction('APPROVE')}
              className="w-full cd-btn cd-btn-primary py-2 text-xs font-bold justify-center"
            >
              <Fingerprint className="w-3.5 h-3.5" />
              <span>{t.signDecision}</span>
            </button>
          </div>

          {/* Cryptographic WORM Audit Verification Lock */}
          <div className="cd-card p-3 space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between text-[var(--cd-text-muted)]">
              <span>WORM LEDGER ATTESTATION</span>
              <Lock className="w-3 h-3 text-emerald-400" />
            </div>
            <div className="text-[10px] text-[var(--cd-text-secondary)] break-all">
              Hash: sha256:e4b9a1f8872c01994bca118d092
            </div>
            <div className="text-[10px] text-[var(--cd-text-muted)]">
              Immutable timestamp: 2026-09-26T04:15:22.419Z
            </div>
            <div className="text-[10px] text-emerald-400 font-bold">
              ✓ Signatory Hardware Key: YUBI-9921
            </div>
          </div>

          {/* BAFA ICP Linked Criteria */}
          <div className="cd-card p-3 space-y-1.5 text-xs">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
              BAFA ICP Criteria Governed:
            </div>
            <div className="space-y-1 text-[11px] text-[var(--cd-text-secondary)]">
              <div>Criterion 04: Transaction Screening & ECCN</div>
              <div>Criterion 09: Third-Party & Consignee Due Diligence</div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
