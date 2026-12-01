import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export default function PartySearch({ value, onChange, required = false }) {
  const [query, setQuery] = useState('');
  const [parties, setParties] = useState([]);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      apiFetch(`/api/v1/parties?q=${encodeURIComponent(query)}&limit=20`)
        .then((result) => {
          setParties(result.parties || []);
          setError('');
        })
        .catch((requestError) => setError(requestError.message));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  function choose(party) {
    setSelected(party);
    setQuery(party.legal_name);
    onChange(party);
  }

  return (
    <div className="relative">
      <input
        className="field"
        required={required}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          if (selected) {
            setSelected(null);
            onChange(null);
          }
        }}
        placeholder="Search English or Arabic name, country, or registration"
      />
      <input type="hidden" value={value || ''} required={required} readOnly />
      {query && !selected && parties.length > 0 && (
        <div className="absolute z-20 mt-2 max-h-64 w-full overflow-y-auto rounded-xl border border-white/10 bg-slate-950 p-2 shadow-2xl">
          {parties.map((party) => (
            <button
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-white/5"
              key={party.id}
              type="button"
              onClick={() => choose(party)}
            >
              <span>
                <strong className="block text-sm text-white">{party.legal_name}</strong>
                {party.arabic_name && <span className="block text-xs text-slate-400" dir="rtl">{party.arabic_name}</span>}
                <span className="text-xs text-slate-500">{party.registration_no || party.id}</span>
              </span>
              <span className="text-xs text-slate-400">{party.country_code || '—'}</span>
            </button>
          ))}
        </div>
      )}
      {selected && <p className="mt-2 text-xs text-emerald-300">Selected: {selected.legal_name}</p>}
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
    </div>
  );
}