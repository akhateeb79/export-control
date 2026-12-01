import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const CRITERION_LABELS = [
  [1, 'Management Commitment', 'Signed management commitment, active programme status'],
  [2, 'Risk Analysis', 'Current risk profile reviewed and CECO-approved within 12 months'],
  [3, 'Organisational Structure', 'CECO designated, deputy CECO, current org chart'],
  [4, 'Human Resources & Qualifications', 'All active ICP staff verified and qualified'],
  [5, 'Workflow Management & ITT', 'Current process manual, ITT policy documented, red flag checks'],
  [6, 'Record Keeping', 'Audit evidence, regulatory submissions, export licence monitoring'],
  [7, 'Staff Training', 'All active ICP staff trained within the last 12 months'],
  [8, 'ICP Audit', 'Internal audit conducted within the last 3 years'],
  [9, 'Physical & IT Security', 'Access controls and IT security measures in place'],
];

function ScoreRing({ score }) {
  const color = score >= 80 ? '#10b981' : score >= 50 ? '#f59e0b' : '#ef4444';
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{
        width: 80, height: 80, borderRadius: '50%',
        background: `conic-gradient(${color} ${score * 3.6}deg, var(--cd-bg-surface-raised) 0)`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        margin: '0 auto', position: 'relative'
      }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%',
          background: 'var(--cd-bg-surface)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexDirection: 'column'
        }}>
          <span style={{ fontSize: 18, fontWeight: 700, color }}>{score}</span>
          <span style={{ fontSize: 10, color: 'var(--cd-text-muted)' }}>/ 100</span>
        </div>
      </div>
    </div>
  );
}

export default function ICPAuditReadiness() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/v1/icp/audit-readiness')
      .then(d => { setData(d); setLoading(false); })
      .catch(e => { setError(e.message); setLoading(false); });
  }, []);

  if (loading) return <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--cd-bg-page)', color: 'var(--cd-text-muted)', fontSize: 12 }}>Loading audit readiness data…</div>;
  if (error) return <div style={{ flex: 1, background: 'var(--cd-bg-page)', padding: 24 }}><div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12 }}>{error}</div></div>;

  const { criteria = {}, overall_health = 0, checklist = {} } = data || {};

  const overallColor = overall_health >= 80 ? '#10b981' : overall_health >= 50 ? '#f59e0b' : '#ef4444';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>BAFA ICP Programme</div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', margin: 0, letterSpacing: '-0.02em' }}>BAFA Audit Readiness Checklist</h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>Assessment of your ICP programme across all 9 BAFA criteria. Use this view to prepare for an external audit.</p>
        </div>
        <button className="cd-btn cd-btn-secondary" onClick={() => window.print()}>Print / Download</button>
      </div>
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* Overall Score */}
      <div className="cd-card" style={{ marginBottom: 24, textAlign: 'center', padding: 32 }}>
        <div style={{ fontSize: 13, color: 'var(--cd-text-muted)', marginBottom: 16 }}>Overall ICP Readiness</div>
        <div style={{
          width: 120, height: 120, borderRadius: '50%', margin: '0 auto 16px',
          background: `conic-gradient(${overallColor} ${overall_health * 3.6}deg, var(--cd-bg-surface-raised) 0)`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative'
        }}>
          <div style={{
            width: 96, height: 96, borderRadius: '50%',
            background: 'var(--cd-bg-surface)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column'
          }}>
            <span style={{ fontSize: 28, fontWeight: 700, color: overallColor }}>{overall_health}</span>
            <span style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>/ 100</span>
          </div>
        </div>
        <div style={{ fontSize: 14, color: overallColor, fontWeight: 600 }}>
          {overall_health >= 80 ? 'Audit Ready' : overall_health >= 50 ? 'Gaps Identified' : 'Significant Gaps'}
        </div>
      </div>

      {/* Per-criterion grid */}
      <div style={{ display: 'grid', gap: 16 }}>
        {CRITERION_LABELS.map(([num, label, desc]) => {
          const c = criteria[String(num)] || {};
          const score = c.score ?? 0;
          const clr = score >= 80 ? '#10b981' : score >= 50 ? '#f59e0b' : '#ef4444';
          return (
            <div key={num} className="cd-card" style={{ display: 'grid', gridTemplateColumns: '80px 1fr', gap: 16, alignItems: 'start' }}>
              <ScoreRing score={score} />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>Criterion {num}</span>
                  <span style={{ fontSize: 10, padding: '1px 7px', borderRadius: 4, background: score === 100 ? 'rgba(52,211,153,0.15)' : score >= 50 ? 'rgba(251,191,36,0.15)' : 'rgba(248,113,113,0.15)', color: score === 100 ? '#34D399' : score >= 50 ? '#FBBF24' : '#F87171', border: score === 100 ? '1px solid rgba(52,211,153,0.3)' : score >= 50 ? '1px solid rgba(251,191,36,0.3)' : '1px solid rgba(248,113,113,0.3)', fontFamily: 'var(--cd-font-mono)', fontWeight: 700 }}>
                    {score === 100 ? 'Complete' : score >= 50 ? 'Partial' : 'Incomplete'}
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{label}</div>
                <div style={{ fontSize: 13, color: 'var(--cd-text-muted)', marginBottom: 8 }}>{desc}</div>
                {c.gap && (
                  <div style={{ fontSize: 12, color: '#f59e0b', background: 'rgba(245,158,11,0.08)', borderRadius: 6, padding: '6px 10px' }}>
                    Gap: {c.gap}
                  </div>
                )}
                {num === 5 && (
                  <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[['process_manual_current','Process manual',false],['itt_policy_documented','ITT policy',false],['red_flag_assessments_conducted','Red flag assessments',true]].map(([k,lbl,warn]) => (
                      <span key={k} style={{ fontSize: 10, padding: '1px 7px', borderRadius: 4, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, background: checklist[k] ? 'rgba(52,211,153,0.15)' : warn ? 'rgba(251,191,36,0.15)' : 'rgba(248,113,113,0.15)', color: checklist[k] ? '#34D399' : warn ? '#FBBF24' : '#F87171', border: checklist[k] ? '1px solid rgba(52,211,153,0.3)' : warn ? '1px solid rgba(251,191,36,0.3)' : '1px solid rgba(248,113,113,0.3)' }}>{lbl}</span>
                    ))}
                  </div>
                )}
                {num === 6 && (
                  <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[['export_licences_monitored',`Export licences ${data.active_licences > 0 ? `(${data.active_licences} active)` : '(none)'}`,false],['self_disclosures_recorded',`Self-disclosure register ${data.self_disclosures > 0 ? `(${data.self_disclosures} records)` : '(empty)'}`,true]].map(([k,lbl,warn]) => (
                      <span key={k} style={{ fontSize: 10, padding: '1px 7px', borderRadius: 4, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, background: checklist[k] ? 'rgba(52,211,153,0.15)' : warn ? 'rgba(251,191,36,0.15)' : 'rgba(248,113,113,0.15)', color: checklist[k] ? '#34D399' : warn ? '#FBBF24' : '#F87171', border: checklist[k] ? '1px solid rgba(52,211,153,0.3)' : warn ? '1px solid rgba(251,191,36,0.3)' : '1px solid rgba(248,113,113,0.3)' }}>{lbl}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary checklist */}
      <div className="cd-card" style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 16 }}>Quick Reference Checklist</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8 }}>
          {Object.entries({
            management_commitment: 'Management commitment documented',
            risk_analysis_current: 'Risk analysis current (< 12 months)',
            org_structure: 'Org structure complete (CECO + deputy + chart)',
            staff_qualified: 'All ICP staff qualified',
            process_manual_current: 'Process manual current',
            itt_policy_documented: 'ITT policy documented',
            export_licences_monitored: 'Export licences monitored',
            self_disclosures_recorded: 'Self-disclosure register maintained',
            red_flag_assessments_conducted: 'Red flag assessments conducted',
            staff_trained: 'All staff trained (< 12 months)',
            icp_audit_conducted: 'ICP audit conducted (< 3 years)'
          }).map(([k, label]) => (
            <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <span style={{ color: checklist[k] ? '#10b981' : '#6b7280', fontSize: 16 }}>
                {checklist[k] ? '✓' : '○'}
              </span>
              <span style={{ color: checklist[k] ? 'var(--cd-text-primary)' : 'var(--cd-text-muted)' }}>{label}</span>
            </div>
          ))}
        </div>
      </div>
      </div>
    </div>
  );
}
