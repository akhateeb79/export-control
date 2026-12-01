const STATUS_STYLES = {
  DRAFT: 'border-slate-400/30 bg-slate-400/10 text-slate-300',
  SCREENING: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-200',
  REVIEW_REQUIRED: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  SCREENING_REVIEW: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  ESCALATED: 'border-orange-400/30 bg-orange-400/10 text-orange-200',
  APPROVED: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
  BLOCKED: 'border-rose-400/30 bg-rose-400/10 text-rose-200',
  CLOSED: 'border-slate-400/30 bg-slate-400/10 text-slate-300',
  CLEAR: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
  POSSIBLE_HIT: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  POTENTIAL_HIT: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  CONFIRMED_HIT: 'border-rose-400/30 bg-rose-400/10 text-rose-200'
};

function labelFor(value) {
  return String(value || 'UNKNOWN').replaceAll('_', ' ');
}

export default function StatusBadge({ status, tone, children }) {
  const key = tone || status;
  const style = STATUS_STYLES[key] || 'border-indigo-400/30 bg-indigo-400/10 text-indigo-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${style}`}>
      {children || labelFor(status)}
    </span>
  );
}