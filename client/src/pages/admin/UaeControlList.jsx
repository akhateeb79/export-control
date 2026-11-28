import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '../../lib/api';

const GOOD_TYPES = ['', 'Chemical', 'Strategic'];

const S = {
  page:       { display: 'flex', flexDirection: 'column', gap: 20 },
  heading:    { fontSize: 20, fontWeight: 700, color: 'var(--cd-text-primary,#f1f5f9)', margin: 0 },
  sub:        { fontSize: 13, color: 'var(--cd-text-muted,#94a3b8)', marginTop: 4 },
  statsGrid:  { display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 12 },
  statCard:   { background: 'var(--cd-bg-surface-raised,#1e293b)', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 8, padding: '12px 16px' },
  statLabel:  { fontSize: 11, color: 'var(--cd-text-muted,#94a3b8)', textTransform: 'uppercase', letterSpacing: '0.06em' },
  statValue:  { fontSize: 22, fontWeight: 700, color: 'var(--cd-text-primary,#f1f5f9)', marginTop: 4, fontFamily: 'var(--cd-font-mono,monospace)' },
  toolbar:    { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  input:      { flex: 1, minWidth: 220, background: 'var(--cd-bg-surface-raised,#1e293b)', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 6, padding: '7px 12px', fontSize: 13, color: 'var(--cd-text-primary,#f1f5f9)', outline: 'none' },
  select:     { background: 'var(--cd-bg-surface-raised,#1e293b)', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 6, padding: '7px 12px', fontSize: 13, color: 'var(--cd-text-primary,#f1f5f9)', outline: 'none' },
  btnPrimary: { background: 'var(--cd-accent-primary,#0ea5e9)', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  btnImport:  { background: 'var(--cd-bg-surface-raised,#1e293b)', color: 'var(--cd-accent-primary,#0ea5e9)', border: '1px solid var(--cd-accent-primary,#0ea5e9)', borderRadius: 6, padding: '7px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  btnNav:     { background: 'var(--cd-bg-surface-raised,#1e293b)', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 6, padding: '6px 14px', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-primary,#f1f5f9)', cursor: 'pointer' },
  table:      { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th:         { padding: '8px 12px', textAlign: 'left', fontSize: 11, fontWeight: 600, color: 'var(--cd-text-muted,#94a3b8)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--cd-border-default,#334155)', background: 'var(--cd-bg-surface-raised,#1e293b)' },
  td:         { padding: '8px 12px', borderBottom: '1px solid var(--cd-border-subtle,#1e293b)', color: 'var(--cd-text-secondary,#cbd5e1)' },
  badge:      (on, yes, no) => ({ display: 'inline-block', borderRadius: 4, padding: '2px 7px', fontSize: 11, fontWeight: 600, background: on ? (yes === 'orange' ? 'rgba(234,88,12,0.2)' : 'rgba(220,38,38,0.2)') : 'rgba(100,116,139,0.2)', color: on ? (yes === 'orange' ? '#fb923c' : '#f87171') : '#94a3b8' }),
  meta:       { fontSize: 12, color: 'var(--cd-text-muted,#94a3b8)' },
  error:      { background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.3)', borderRadius: 6, padding: '10px 14px', fontSize: 13, color: '#f87171' },
  success:    { fontSize: 12, color: '#4ade80' },
  pagination: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13, color: 'var(--cd-text-muted,#94a3b8)' },
};

export default function UaeControlList() {
  const [stats, setStats]                   = useState(null);
  const [entries, setEntries]               = useState([]);
  const [total, setTotal]                   = useState(0);
  const [page, setPage]                     = useState(1);
  const [inputValue, setInputValue]         = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [goodType, setGoodType]             = useState('');
  const [loading, setLoading]               = useState(false);
  const [statsError, setStatsError]         = useState(null);
  const [importing, setImporting]           = useState(false);
  const [importResult, setImportResult]     = useState(null);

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
  useEffect(() => { loadEntries(page, committedQuery, goodType); }, [loadEntries, page, committedQuery, goodType]);

  async function handleImport() {
    setImporting(true);
    setImportResult(null);
    try {
      const data = await apiFetch('/api/v1/admin/uae-control-list/import', { method: 'POST' });
      setImportResult({ ok: true, message: `Done — ${data.inserted} inserted, ${data.updated} updated (${data.total} total)` });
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
    <div style={S.page}>

      {/* Header */}
      <div>
        <h1 style={S.heading}>UAE National Control List</h1>
        <p style={S.sub}>Chemicals and strategic goods controlled under UAE law, independent of the US EAR/CCL.</p>
      </div>

      {/* Error */}
      {statsError && <div style={S.error}>Failed to load statistics: {statsError}</div>}

      {/* Stats */}
      {stats && (
        <div style={S.statsGrid}>
          {[
            ['Total Entries',    stats.stats?.total],
            ['Controlled',       stats.stats?.controlled],
            ['Need Declaration', stats.stats?.needs_declaration],
            ['Chemicals',        stats.stats?.chemicals],
            ['Strategic Goods',  stats.stats?.strategic_goods],
          ].map(([label, value]) => (
            <div key={label} style={S.statCard}>
              <div style={S.statLabel}>{label}</div>
              <div style={S.statValue}>{value?.toLocaleString() ?? '—'}</div>
            </div>
          ))}
        </div>
      )}

      {/* Import row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        {stats?.last_imported_at && (
          <span style={S.meta}>Last import: {new Date(stats.last_imported_at).toLocaleString()}</span>
        )}
        <button
          onClick={handleImport}
          disabled={importing}
          style={{ ...S.btnImport, opacity: importing ? 0.6 : 1, cursor: importing ? 'not-allowed' : 'pointer' }}
        >
          {importing ? 'Importing…' : '↻ Refresh Import'}
        </button>
        {importResult && (
          <span style={importResult.ok ? S.success : S.error}>{importResult.message}</span>
        )}
      </div>

      {/* Search toolbar */}
      <form onSubmit={handleSearch} style={S.toolbar}>
        <input
          type="search"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Search by name, CAS number, or HS code…"
          style={S.input}
        />
        <select value={goodType} onChange={handleTypeChange} style={S.select}>
          {GOOD_TYPES.map((t) => <option key={t} value={t}>{t || 'All types'}</option>)}
        </select>
        <button type="submit" style={S.btnPrimary}>Search</button>
      </form>

      {/* Table */}
      <div style={{ overflowX: 'auto', border: '1px solid var(--cd-border-default,#334155)', borderRadius: 8 }}>
        <table style={S.table}>
          <thead>
            <tr>
              {['#', 'Type', 'Scientific Name', 'Product Name', 'CAS', 'HS Code', 'Controlled', 'Declaration'].map((h) => (
                <th key={h} style={S.th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(10)].map((_, i) => (
                <tr key={i}>
                  {[...Array(8)].map((__, j) => (
                    <td key={j} style={S.td}>
                      <div style={{ height: 12, borderRadius: 4, background: 'var(--cd-border-default,#334155)', width: j === 2 ? '75%' : j === 3 ? '55%' : '35%', animation: 'pulse 1.5s ease-in-out infinite' }} />
                    </td>
                  ))}
                </tr>
              ))
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ ...S.td, textAlign: 'center', padding: 24, color: 'var(--cd-text-muted,#94a3b8)' }}>
                  {total === 0 && !committedQuery ? 'No entries loaded. Click ↻ Refresh Import to import.' : 'No matching entries.'}
                </td>
              </tr>
            ) : entries.map((entry) => (
              <tr key={entry.id} style={{ cursor: 'default' }}>
                <td style={{ ...S.td, color: 'var(--cd-text-muted,#94a3b8)', fontFamily: 'monospace' }}>{entry.seq_no}</td>
                <td style={S.td}>{entry.good_type}</td>
                <td style={{ ...S.td, color: 'var(--cd-text-primary,#f1f5f9)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.scientific_name}>{entry.scientific_name}</td>
                <td style={{ ...S.td, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.product_name || ''}>{entry.product_name || '—'}</td>
                <td style={{ ...S.td, fontFamily: 'monospace', fontSize: 12 }}>{entry.cas_number || '—'}</td>
                <td style={{ ...S.td, fontFamily: 'monospace', fontSize: 12 }}>{entry.hs_code || '—'}</td>
                <td style={S.td}><span style={S.badge(entry.controlled_good, 'orange')}>{entry.controlled_good ? 'Yes' : 'No'}</span></td>
                <td style={S.td}><span style={S.badge(entry.needs_declaration, 'red')}>{entry.needs_declaration ? 'Required' : 'No'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {total > 0 && (
        <div style={S.pagination}>
          <span>{total.toLocaleString()} entries · page {page} of {totalPages}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
              style={{ ...S.btnNav, opacity: page === 1 ? 0.4 : 1, cursor: page === 1 ? 'not-allowed' : 'pointer' }}
            >
              ← Previous
            </button>
            <button
              disabled={page === totalPages}
              onClick={() => setPage((p) => p + 1)}
              style={{ ...S.btnNav, opacity: page === totalPages ? 0.4 : 1, cursor: page === totalPages ? 'not-allowed' : 'pointer' }}
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
