function value(item, ...keys) {
  for (const key of keys) {
    if (item?.[key] !== undefined && item?.[key] !== null) return item[key];
  }
  return '—';
}

function label(value) {
  return String(value || '').replaceAll('_', ' ');
}

function Score({ label, value: score }) {
  return <div className="metric"><span className="data-label">{label}</span><strong>{score}</strong></div>;
}

export default function CaseEvaluation({ evaluation }) {
  if (!evaluation) return null;
  const quality = evaluation.decision_quality_breakdown || evaluation.quality || {};
  const agents = evaluation.agent_signals || evaluation.agents || [];
  const conflicts = evaluation.agent_conflicts || evaluation.conflicts || [];
  const risk = evaluation.risk_context || evaluation.risk || {};
  const outliers = evaluation.outlier_list || evaluation.outliers || [];
  return (
    <section className="panel mb-5 case-evaluation">
      <div className="section-heading"><div><p className="eyebrow">Evaluation</p><h2>Decision quality and model evaluation</h2></div></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Score label="Risk band" value={`${value(evaluation, 'risk_band')} ${evaluation.risk_score == null ? '' : `(${evaluation.risk_score}/100)`}`} />
        <Score label="Decision quality" value={`${value(evaluation, 'decision_quality_score', 'quality_score')}/100 · Grade ${value(evaluation, 'decision_quality_grade')}`} />
        <Score label="Agent agreement" value={`${value(evaluation, 'agent_agreement_score', 'agreement_score')}/100 · ${value(evaluation, 'agent_agreement')}`} />
        <Score label="Compliance completeness" value={`${value(evaluation, 'compliance_completeness')}/100`} />
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="subpanel"><p className="eyebrow">Decision-quality breakdown</p>
          <div className="mt-3 grid gap-2">{Object.entries(quality).filter(([, item]) => item && typeof item === 'object' && 'score' in item).map(([key, item]) => <div key={key} className="flex items-start justify-between gap-3 text-sm"><span className={item.pass ? 'text-emerald-300' : 'text-amber-300'}>{item.pass ? '✓' : '•'} {label(key)}</span><strong className="text-right text-white">{item.score}/{item.max}<small className="block max-w-64 font-normal text-slate-500">{item.detail}</small></strong></div>)}</div>
        </div>
        <div className="subpanel"><p className="eyebrow">Risk context</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">{Object.entries(risk).map(([key, item]) => <div key={key} className="flex justify-between gap-3 text-sm"><span className="text-slate-400">{label(key)}</span><strong className="text-white">{typeof item === 'object' ? JSON.stringify(item) : String(item ?? '—')}</strong></div>)}</div>
        </div>
      </div>
      {agents.length > 0 && <div className="mt-4 overflow-x-auto"><table className="data-table"><thead><tr><th>Agent</th><th>Risk signal</th><th>Confidence</th><th>Detail</th></tr></thead><tbody>{agents.map((agent, index) => <tr key={agent.id || agent.name || agent.agent || index}><td>{agent.name || agent.agent || agent.id || 'Agent'}</td><td>{agent.risk_signal || agent.decision || agent.outcome || '—'}</td><td>{agent.confidence == null ? '—' : `${Math.round(Number(agent.confidence) * 100)}%`}</td><td>{agent.detail || '—'}</td></tr>)}</tbody></table></div>}
      {conflicts.length > 0 && <div className="callout callout-warning mt-4"><strong>Agent conflicts</strong><span>{conflicts.map((item) => typeof item === 'string' ? item : item.description || item.reason || JSON.stringify(item)).join(' · ')}</span></div>}
      {outliers.length > 0 && <div className="mt-4 flex flex-wrap gap-2"><span className="data-label w-full">Outlier flags</span>{outliers.map((item, index) => <span className="chip" key={index}>{typeof item === 'string' ? label(item) : item.label || item.reason || item.type || JSON.stringify(item)}</span>)}</div>}
    </section>
  );
}