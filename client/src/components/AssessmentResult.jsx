function scoreTone(score) {
  if (Number(score) >= 70) return 'text-rose-300';
  if (Number(score) >= 40) return 'text-amber-300';
  return 'text-emerald-300';
}

export default function AssessmentResult({ assessments = [] }) {
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">03 / risk assessment</p>
          <h2>Assessment results</h2>
        </div>
        <span className="muted">{assessments.length} assessments</span>
      </div>
      {!assessments.length ? (
        <div className="empty-state">No end-user or end-use assessments have been recorded.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {assessments.map((assessment, index) => (
            <article className="subpanel" key={assessment.id || `${assessment.assessment_type}-${index}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">{assessment.assessment_type || assessment.type || 'Assessment'}</p>
                  <h3 className="mt-2 text-lg font-semibold text-white">{assessment.title || assessment.assessment_type || 'Risk assessment'}</h3>
                </div>
                <strong className={`text-2xl ${scoreTone(assessment.score)}`}>{assessment.score ?? '—'}</strong>
              </div>
              <p className="mt-4 text-sm leading-6 text-slate-400">{assessment.reasoning || 'No reasoning recorded.'}</p>
              {Array.isArray(assessment.signals) && assessment.signals.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {assessment.signals.map((signal) => <span className="chip" key={String(signal)}>{String(signal)}</span>)}
                </div>
              )}
              {!Array.isArray(assessment.signals) && assessment.signals && <pre className="mt-4 overflow-x-auto whitespace-pre-wrap text-xs text-slate-500">{JSON.stringify(assessment.signals, null, 2)}</pre>}
              <details className="mt-4 text-xs text-slate-500"><summary className="cursor-pointer text-cyan-200">Full assessment record</summary><pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(assessment, null, 2)}</pre></details>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}