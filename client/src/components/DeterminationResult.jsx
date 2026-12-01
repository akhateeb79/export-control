const OUTCOMES = {
  LICENCE_REQUIRED: {
    label: 'Licence required',
    description: 'A licence is required before this transaction can proceed.',
    style: 'border-rose-400/30 bg-rose-400/10 text-rose-100',
    accent: 'bg-rose-400'
  },
  NO_LICENCE_DETERMINED: {
    label: 'No licence determined',
    description: 'The available evidence does not identify a licence requirement.',
    style: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-100',
    accent: 'bg-emerald-400'
  },
  INSUFFICIENT_INFORMATION: {
    label: 'Insufficient information',
    description: 'More information is required before a defensible determination can be made.',
    style: 'border-amber-400/30 bg-amber-400/10 text-amber-100',
    accent: 'bg-amber-400'
  }
};

function normalizeOutcome(value) {
  const normalized = String(value || '').toUpperCase();
  if (['REQUIRED', 'LICENCE_REQUIRED'].includes(normalized)) return 'LICENCE_REQUIRED';
  if (['NLR', 'NO_LICENCE_APPARENT', 'NO_LICENCE_DETERMINED'].includes(normalized)) return 'NO_LICENCE_DETERMINED';
  if (['INSUFFICIENT_INFORMATION', 'INSUFFICIENT', 'UNVERIFIABLE'].includes(normalized)) return 'INSUFFICIENT_INFORMATION';
  return normalized || 'INSUFFICIENT_INFORMATION';
}

export default function DeterminationResult({ licence }) {
  const determination = licence?.determination || licence || null;
  const outcome = normalizeOutcome(determination?.outcome || determination?.result_outcome);
  const copy = OUTCOMES[outcome] || OUTCOMES.INSUFFICIENT_INFORMATION;
  const conditions = licence?.condition_evaluations || determination?.condition_evaluations || [];
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">04 / legal conclusion</p>
          <h2>Licence determination</h2>
        </div>
        <span className="muted">Latest determination</span>
      </div>
      {!determination ? (
        <div className="empty-state">No licence determination has been recorded.</div>
      ) : (
        <div className={`overflow-hidden rounded-2xl border ${copy.style}`}>
          <div className={`h-1.5 ${copy.accent}`} />
          <div className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] opacity-70">Determination outcome</p>
                <h3 className="mt-2 text-2xl font-bold">{copy.label}</h3>
                <p className="mt-2 max-w-2xl text-sm opacity-80">{copy.description}</p>
              </div>
              <span className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold tracking-[0.12em]">{outcome}</span>
            </div>
            {determination.reasoning && <p className="mt-6 border-t border-white/10 pt-5 text-sm leading-6 opacity-80">{determination.reasoning}</p>}
            {conditions.length > 0 && (
              <div className="mt-6 border-t border-white/10 pt-5">
                <p className="text-xs font-bold uppercase tracking-[0.15em] opacity-70">Exception conditions</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {conditions.map((condition, index) => (
                    <div className="rounded-xl border border-white/10 bg-black/10 p-3 text-sm" key={condition.condition_id || index}>
                      <div className="flex items-center justify-between gap-3">
                        <span>{condition.exception_code || condition.condition_text || 'Condition'}</span>
                        <strong>{condition.status || 'UNVERIFIABLE'}</strong>
                      </div>
                      {condition.evidence && <p className="mt-1 text-xs opacity-70">{condition.evidence}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <details className="mt-6 border-t border-white/10 pt-5 text-xs opacity-80"><summary className="cursor-pointer font-semibold">Full determination record</summary><pre className="mt-3 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(licence, null, 2)}</pre></details>
          </div>
        </div>
      )}
    </section>
  );
}