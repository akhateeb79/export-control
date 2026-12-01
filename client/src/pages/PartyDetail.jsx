import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { EmptyState, ErrorState, Skeleton } from '../components/Ui';

export default function PartyDetail() {
  const { id } = useParams();
  const [party, setParty] = useState(null);
  const [state, setState] = useState({ loading: true, error: '' });
  async function load() {
    setState({ loading: true, error: '' });
    try { const result = await apiFetch(`/api/v1/parties/${id}`); setParty(result.party); setState({ loading: false, error: '' }); } catch (error) { setState({ loading: false, error: error.message }); }
  }
  useEffect(() => { load(); }, [id]);
  if (state.loading) return <div className="page"><Skeleton rows={8} /></div>;
  if (state.error) return <div className="page"><ErrorState message={state.error} onRetry={load} /></div>;
  return <div className="page"><div className="mb-7 flex items-center gap-3 text-sm text-slate-500"><Link to="/parties">Parties</Link><span>/</span><span className="text-slate-300">{party.legal_name}</span></div><header className="page-header"><div><p className="eyebrow">Party registry / profile</p><h1>{party.legal_name}</h1>{party.arabic_name && <p className="party-arabic-name" dir="rtl">{party.arabic_name}</p>}<p className="page-subtitle">{party.country_code || 'Country not recorded'} · {party.registration_no || 'Registration not recorded'}</p></div><span className="ui-badge ui-badge-success">Active record</span></header><div className="party-detail-grid"><section className="panel"><p className="eyebrow">Party details</p><div className="detail-list"><div><span>English legal name</span><strong>{party.legal_name}</strong></div><div><span>Arabic legal name</span><strong dir="rtl">{party.arabic_name || '—'}</strong></div><div><span>Country</span><strong>{party.country_code || '—'}</strong></div><div><span>Registration number</span><strong>{party.registration_no || '—'}</strong></div><div><span>Address</span><strong>{party.address || '—'}</strong></div><div><span>Owners</span><strong>{party.owners?.length || 0}</strong></div></div></section><section className="panel"><div className="section-heading"><div><p className="eyebrow">Activity</p><h2>Screening history</h2></div></div><EmptyState title="No party screening history available" description="Screening records remain attached to their compliance cases in the current API." /><div className="section-heading mt-8"><div><p className="eyebrow">Related work</p><h2>Case history</h2></div></div><EmptyState title="No linked cases returned" description="Open a case from the case registry to review its complete party context." action={<Link className="button-secondary" to="/cases/registry">Open case registry</Link>} /></section></div></div>;
}