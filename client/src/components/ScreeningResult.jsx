import StatusBadge from './StatusBadge';

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

export default function ScreeningResult({ results = [], blocked = false }) {
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">01 / sanctions intelligence</p>
          <h2>Screening results</h2>
        </div>
        <span className="muted">{results.length} source checks</span>
      </div>
      {blocked && (
        <div className="callout callout-danger">
          <strong>Permanent sanctions block</strong>
          <span>A confirmed blocking match is active. This case cannot be overridden by any role.</span>
        </div>
      )}
      {!results.length ? (
        <div className="empty-state">No screening records have been recorded yet.</div>
      ) : (
        <div className="divide-y divide-white/7">
          {results.map((result, index) => (
            <div className="result-row" key={result.id || `${result.source_code}-${index}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-white">{result.source_code || result.source || 'Sanctions source'}</p>
                  <StatusBadge status={result.status} />
                </div>
                <p className="mt-1 text-sm text-slate-400">
                  {result.triggering_variant ? `Matched variant: ${result.triggering_variant}` : 'No triggering variant recorded'}
                </p>
                <p className="mt-1 text-xs text-slate-500">Party {result.party_id || '—'} · List version {result.list_version_id || '—'} · Matched entry {result.matched_entry_id || '—'}</p>
                <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer text-cyan-200">Full screening record</summary><pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(result, null, 2)}</pre></details>
              </div>
              <div className="text-right text-xs text-slate-500">
                <p>{result.top_score != null ? `Score ${result.top_score}` : 'No score'}</p>
                <p className="mt-1">{formatDate(result.screened_at)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}