import React, { useState } from 'react';
import { Language, ShipmentCase } from '../../types';
import { getT } from '../../i18n';
import { mockCases } from '../../mockData';
import { 
  Download, 
  Search, 
  Filter, 
  AlertOctagon, 
  CheckCircle2, 
  Clock, 
  ArrowUpRight,
  Shield,
  FileSpreadsheet,
  Check
} from 'lucide-react';

interface ComplianceRegisterScreenProps {
  lang: Language;
  onSelectCase: (caseId: string) => void;
}

export const ComplianceRegisterScreen: React.FC<ComplianceRegisterScreenProps> = ({
  lang,
  onSelectCase,
}) => {
  const t = getT(lang);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [eccnFilter, setEccnFilter] = useState('ALL');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const filtered = mockCases.filter((c) => {
    if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
    if (eccnFilter !== 'ALL') {
      const hasEccn = c.lineItems.some((i) => i.eccn.startsWith(eccnFilter));
      if (!hasEccn) return false;
    }
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      return (
        c.referenceNo.toLowerCase().includes(q) ||
        c.destinationCountry.toLowerCase().includes(q) ||
        c.parties.some((p) => p.name.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleExportRegister = () => {
    setExportNotice(
      lang === 'ar'
        ? 'تم تصدير سجل الامتثال الرسمي الموثق تشفيرياً بنجاح (CSV / Audit PDF).'
        : 'Official Cryptographic Compliance Case Register Exported (CSV / Audit PDF).'
    );
    setTimeout(() => setExportNotice(null), 4000);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {exportNotice && (
        <div className="bg-emerald-950 border-b border-emerald-500/40 text-emerald-300 px-6 py-2 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400" />
            <span>{exportNotice}</span>
          </div>
          <button onClick={() => setExportNotice(null)} className="font-mono text-xs">
            DISMISS
          </button>
        </div>
      )}

      {/* Header */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'سجل قضايا الامتثال والرقابة الرسمي' : 'Official Compliance Case Register'}
            </h1>
            <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] font-mono text-[var(--cd-text-muted)] font-semibold">
              §8 AWV STATUTORY LEDGER
            </span>
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'السجل القانوني المعتمد لكافة الشحنات وقرارات الفحص الرقابي الخاضعة للتدقيق الحكومي.'
              : 'Official legal registry of all screened re-export transactions, tamper-proof WORM hashes, and determinations.'}
          </p>
        </div>

        <button
          onClick={handleExportRegister}
          className="cd-btn cd-btn-secondary text-xs flex items-center gap-2"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
          <span>{lang === 'ar' ? 'تصدير السجل القانوني الكامل' : 'Export Full Register (CSV/PDF)'}</span>
        </button>
      </div>

      {/* Portfolio Analytics Panel */}
      <div className="grid grid-cols-2 md:grid-cols-4 border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)]">
        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'إجمالي الحالات بالسجل' : 'Total Screened Volume'}
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-text-primary)] mt-1 tabular-nums">
            14,291
          </div>
          <div className="text-[10px] text-[var(--cd-text-muted)] mt-0.5">
            10-Year retention compliant
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-[var(--cd-status-blocked-text)] uppercase tracking-wider">
            {lang === 'ar' ? 'القيمة المحظورة لمنع العقوبات' : 'Prohibited Value Blocked'}
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-status-blocked-text)] mt-1 tabular-nums">
            $8.42M
          </div>
          <div className="text-[10px] text-[var(--cd-status-blocked-text)]/80 mt-0.5">
            Prevented unlawful diversion
          </div>
        </div>

        <div className="p-4 border-e border-[var(--cd-border-subtle)]">
          <div className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">
            {lang === 'ar' ? 'نسبة الإفراج النظامي المباشر' : 'Clean Clearance Rate'}
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400 mt-1 tabular-nums">
            94.6%
          </div>
          <div className="text-[10px] text-emerald-400/80 mt-0.5">
            Zero-hit verified bilateral trade
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
            {lang === 'ar' ? 'متوسط زمن معالجة الوكلاء' : 'Avg Agent Response'}
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--cd-text-primary)] mt-1 tabular-nums">
            1.82s
          </div>
          <div className="text-[10px] text-[var(--cd-text-muted)] mt-0.5">
            Full 9-agent sequence
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface-raised)]/30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {/* Search */}
          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--cd-text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث برقم الشحنة أو المشتري...' : 'Filter reference, party, port...'}
              className="cd-input ps-8 py-1.5 text-xs"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="cd-input text-xs py-1.5 w-auto"
            aria-label="Filter by Status"
          >
            <option value="ALL">{lang === 'ar' ? 'جميع الحالات' : 'All Statuses'}</option>
            <option value="APPROVED">{lang === 'ar' ? 'موافق عليه' : 'Approved'}</option>
            <option value="BLOCKED">{lang === 'ar' ? 'محظور' : 'Blocked'}</option>
            <option value="PENDING">{lang === 'ar' ? 'معلّق' : 'Pending'}</option>
          </select>

          {/* ECCN Category Filter */}
          <select
            value={eccnFilter}
            onChange={(e) => setEccnFilter(e.target.value)}
            className="cd-input text-xs py-1.5 w-auto font-mono"
            aria-label="Filter by ECCN Category"
          >
            <option value="ALL">{lang === 'ar' ? 'كافة تصنيفات ECCN' : 'All ECCN Categories'}</option>
            <option value="6A">Category 6 (Sensors & Lasers)</option>
            <option value="2B">Category 2 (Materials Processing)</option>
            <option value="5A">Category 5 (Telecommunications/Crypto)</option>
          </select>
        </div>

        <div className="text-xs text-[var(--cd-text-muted)] font-mono">
          Showing {filtered.length} of {mockCases.length} records
        </div>
      </div>

      {/* Main Data Table */}
      <div className="flex-1 overflow-x-auto p-4">
        <table className="cd-table">
          <thead>
            <tr>
              <th>{lang === 'ar' ? 'رقم الحالة والسجل' : 'Case Reference'}</th>
              <th>{lang === 'ar' ? 'تاريخ التقديم' : 'Date'}</th>
              <th>{lang === 'ar' ? 'الوجهة والميناء' : 'Destination'}</th>
              <th>{lang === 'ar' ? 'المستلم' : 'Consignee'}</th>
              <th>{lang === 'ar' ? 'تصنيف ECCN' : 'Primary ECCN'}</th>
              <th>{lang === 'ar' ? 'درجة المخاطر' : 'Risk Score'}</th>
              <th>{lang === 'ar' ? 'الحالة الرقابية' : 'Status'}</th>
              <th>{lang === 'ar' ? 'المسؤولية' : 'Liability'}</th>
              <th></th>
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {filtered.map((c) => (
              <tr
                key={c.id}
                onClick={() => onSelectCase(c.id)}
                className="cursor-pointer transition-colors"
              >
                <td className="font-bold text-[var(--cd-accent-primary)]">
                  {c.referenceNo}
                </td>
                <td className="text-[var(--cd-text-muted)] text-[11px]">
                  {c.submissionDate}
                </td>
                <td className="font-sans text-[var(--cd-text-primary)]">
                  {c.destinationPort}
                </td>
                <td className="font-sans text-[var(--cd-text-primary)] truncate max-w-[180px]">
                  {c.parties[1]?.name || 'N/A'}
                </td>
                <td className="text-purple-400 font-bold">
                  {c.lineItems[0]?.eccn || 'EAR99'}
                </td>
                <td className="tabular-nums">
                  <span
                    className={`font-bold ${
                      c.riskScore > 75
                        ? 'text-red-400'
                        : c.riskScore > 40
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {c.riskScore}/100
                  </span>
                </td>
                <td>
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
                </td>
                <td>
                  {c.cecoPersonalLiabilityFlag ? (
                    <span className="text-[10px] text-rose-400 font-bold bg-rose-950/40 px-1.5 py-0.5 rounded border border-rose-500/30">
                      §18 AWG
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--cd-text-muted)]">
                      Standard
                    </span>
                  )}
                </td>
                <td className="text-end">
                  <button className="text-[var(--cd-text-muted)] hover:text-[var(--cd-text-primary)]">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
