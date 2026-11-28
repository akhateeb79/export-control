import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '../../lib/api';

const GOOD_TYPES = ['', 'Chemical', 'Strategic'];

export default function UaeControlList() {
  const [stats, setStats]           = useState(null);
  const [entries, setEntries]       = useState([]);
  const [total, setTotal]           = useState(0);
  const [page, setPage]             = useState(1);
  const [inputValue, setInputValue] = useState('');      // what the user is typing
  const [committedQuery, setCommittedQuery] = useState(''); // what was last searched
  const [goodType, setGoodType]     = useState('');
  const [loading, setLoading]       = useState(false);
  const [statsError, setStatsError] = useState(null);
  const [importing, setImporting]   = useState(false);
  const [importResult, setImportResult] = useState(null);

  const loadStats = useCallback(async () => {
    try {
      const data = await apiFetch('/api/v1/admin/uae-control-list/stats');
      setStats(data);
    } catch (err) {
      setStatsError(err.message);
    }
  }, []);

  const loadEntries = useCallback(async (currentPage, q, type) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: currentPage });
      if (q) params.set('q', q);
      if (type) params.set('type', type);
      const data = await apiFetch(`/api/v1/admin/uae-control-list/search?${params}`);
      setEntries(data.entries || []);
      setTotal(data.total || 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);

  // Only fires when committedQuery, goodType, or page changes — not on every keystroke
  useEffect(() => { loadEntries(page, committedQuery, goodType); }, [loadEntries, page, committedQuery, goodType]);

  async function handleImport() {
    setImporting(true);
    setImportResult(null);
    try {
      const data = await apiFetch('/api/v1/admin/uae-control-list/import', { method: 'POST' });
      setImportResult({ ok: true, message: `Import complete — ${data.inserted} inserted, ${data.updated} updated (${data.total} total)` });
      loadStats();
      loadEntries(1, committedQuery, goodType);
    } catch (err) {
      setImportResult({ ok: false, message: err.message });
    } finally {
      setImporting(false);
    }
  }

  function handleSearch(e) {
    e.preventDefault();
    setPage(1);
    setCommittedQuery(inputValue);
  }

  function handleTypeChange(e) {
    setGoodType(e.target.value);
    setPage(1);
  }

  const totalPages = Math.ceil(total / 50);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">UAE National Control List</h1>
        <p className="mt-1 text-sm text-slate-400">
          Chemicals and strategic goods controlled under UAE law, independent of the US EAR/CCL.
        </p>
      </div>

      {statsError && (
        <div className="rounded border border-red-700/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          Failed to load statistics: {statsError}
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-5 gap-4">
          {[
            { label: 'Total Entries',    value: stats.stats?.total?.toLocaleString() },
            { label: 'Controlled',       value: stats.stats?.controlled?.toLocaleString() },
            { label: 'Need Declaration', value: stats.stats?.needs_declaration?.toLocaleString() },
            { label: 'Chemicals',        value: stats.stats?.chemicals?.toLocaleString() },
            { label: 'Strategic Goods',  value: stats.stats?.strategic_goods?.toLocaleString() },
          ].map(({ label, value }) => (
            <div key={label} className="rounded border border-slate-700 bg-slate-800/50 px-4 py-3">
              <p className="text-xs text-slate-400">{label}</p>
              <p className="mt-1 text-xl font-semibold text-white">{value ?? '—'}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-4">
        {stats?.last_imported_at && (
          <p className="text-xs text-slate-500">
            Last import: {new Date(stats.last_imported_at).toLocaleString()}
          </p>
        )}
        <button
          onClick={handleImport}
          disabled={importing}
          style={{ background: 'var(--cd-accent-primary,#06b6d4)', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 14px', fontSize: 12, fontWeight: 600, cursor: importing ? 'not-allowed' : 'pointer', opacity: importing ? 0.6 : 1 }}
        >
          {importing ? 'Importing…' : '↻ Refresh Import'}
        </button>
        {importResult && (
          <p className={`text-xs ${importResult.ok ? 'text-green-400' : 'text-red-400'}`}>
            {importResult.message}
          </p>
        )}
      </div>

      <form onSubmit={handleSearch} className="flex flex-wrap gap-3">
        <input
          type="search"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Search by name, CAS number, or HS code…"
          className="flex-1 min-w-48 rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
        />
        <select
          value={goodType}
          onChange={handleTypeChange}
          className="rounded border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
        >
          {GOOD_TYPES.map((t) => <option key={t} value={t}>{t || 'All types'}</option>)}
        </select>
        <button type="submit" className="cd-btn cd-btn-primary">Search</button>
      </form>

      <div className="overflow-x-auto rounded border border-slate-700">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-700 bg-slate-800/50">
            <tr>
              {['#', 'Type', 'Scientific Name', 'Product Name', 'CAS', 'HS Code', 'Controlled', 'Declaration'].map((h) => (
                <th key={h} className="px-3 py-2 text-left text-xs font-medium text-slate-400">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {loading ? (
              [...Array(10)].map((_, i) => (
                <tr key={i} className="animate-pulse">
                  {[...Array(8)].map((__, j) => (
                    <td key={j} className="px-3 py-2">
                      <div className="h-3 rounded bg-slate-700/60" style={{ width: j === 2 ? '80%' : j === 3 ? '60%' : '40%' }} />
                    </td>
                  ))}
                </tr>
              ))
            ) : entries.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                {total === 0 && !committedQuery ? 'No entries loaded. Run npm run db:import-uae-list to import.' : 'No matching entries.'}
              </td></tr>
            ) : entries.map((entry) => (
              <tr key={entry.id} className="hover:bg-slate-800/40">
                <td className="px-3 py-2 text-slate-500">{entry.seq_no}</td>
                <td className="px-3 py-2 text-slate-300">{entry.good_type}</td>
                <td className="px-3 py-2 text-white max-w-xs truncate" title={entry.scientific_name}>{entry.scientific_name}</td>
                <td className="px-3 py-2 text-slate-300 max-w-xs truncate" title={entry.product_name || ''}>{entry.product_name || '—'}</td>
                <td className="px-3 py-2 font-mono text-slate-400 text-xs">{entry.cas_number || '—'}</td>
                <td className="px-3 py-2 font-mono text-slate-400 text-xs">{entry.hs_code || '—'}</td>
                <td className="px-3 py-2">
                  <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${entry.controlled_good ? 'bg-orange-900/40 text-orange-300' : 'bg-slate-700 text-slate-400'}`}>
                    {entry.controlled_good ? 'Yes' : 'No'}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${entry.needs_declaration ? 'bg-red-900/40 text-red-300' : 'bg-slate-700 text-slate-400'}`}>
                    {entry.needs_declaration ? 'Required' : 'No'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13, color: 'var(--cd-text-muted,#94a3b8)' }}>
          <span>{total.toLocaleString()} entries · page {page} of {totalPages}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
              style={{ background: 'var(--cd-bg-surface-raised,#1e293b)', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 6, padding: '5px 14px', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-primary,#f1f5f9)', cursor: page === 1 ? 'not-allowed' : 'pointer', opacity: page === 1 ? 0.4 : 1 }}
            >
              ← Previous
            </button>
            <button
              disabled={page === totalPages}
              onClick={() => setPage((p) => p + 1)}
              style={{ background: 'var(--cd-bg-surface-raised,#1e293b)', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 6, padding: '5px 14px', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-primary,#f1f5f9)', cursor: page === totalPages ? 'not-allowed' : 'pointer', opacity: page === totalPages ? 0.4 : 1 }}
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
