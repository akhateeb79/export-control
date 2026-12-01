import { useEffect, useMemo, useState } from 'react';
import { apiFetch, apiFetchRaw } from '../../lib/api';

const GROUPS = [
  {
    label: 'Compliance Data',
    items: [
      ['sanctions_entries', 'Sanctions & List Entries'],
      ['screening_results', 'Screening Results'],
      ['compliance_cases', 'Compliance Cases'],
      ['case_line_items', 'Case Line Items'],
      ['parties', 'Parties'],
      ['documents', 'Documents'],
    ],
  },
  {
    label: 'Platform Configuration',
    items: [
      ['tenants', 'Tenants'],
      ['users', 'Users & Sessions'],
      ['agent_versions', 'Agent Versions & Prompts'],
      ['licence_exceptions', 'Licence Exceptions'],
      ['threshold_definitions', 'Threshold Definitions'],
      ['red_flag_rules', 'Red Flag Rules'],
      ['embargo_programs', 'Embargo Programs'],
      ['notification_rules', 'Notification Rules'],
    ],
  },
  {
    label: 'ICP & Programme Data',
    items: [
      ['icp_programme', 'ICP Programmes'],
      ['icp_staff_records', 'ICP Staff Records'],
      ['icp_training_records', 'ICP Training Records'],
      ['icp_documents', 'ICP Documents'],
      ['icp_audit_logs', 'ICP Audit Logs'],
      ['icp_corrective_actions', 'ICP Corrective Actions'],
      ['icp_whistleblower_reports', 'Whistleblower Reports'],
      ['icp_audit_agent_findings', 'Audit Agent Findings'],
    ],
  },
  {
    label: 'Reporting & Intelligence',
    items: [
      ['compliance_reports', 'Compliance Reports'],
      ['intelligence_reports', 'Intelligence Reports'],
      ['audit_events', 'Audit Events'],
      ['audit_retention_log', 'Retention Log'],
    ],
  },
];

function titleCase(value) {
  return String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function downloadText(text, filename, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function csvFromRows(rows) {
  const fields = rows.length ? Object.keys(rows[0]) : [];
  return [fields.join(','), ...rows.map((row) => fields.map((field) => `"${displayValue(row[field]).replaceAll('"', '""')}"`).join(','))].join('\n');
}

function initialDraft(fields, row = {}) {
  return Object.fromEntries((fields || []).map((field) => [field, row[field] ?? '']));
}

export default function DataManagement() {
  const [metadata, setMetadata] = useState({});
  const [table, setTable] = useState('sanctions_entries');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState('');
  const [order, setOrder] = useState('asc');
  const [selected, setSelected] = useState(new Set());
  const [detail, setDetail] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [draft, setDraft] = useState({});
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalResults, setGlobalResults] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const config = metadata[table] || {};
  const pageLimit = 25;
  const pageCount = Math.max(1, Math.ceil(total / pageLimit));
  const visibleColumns = useMemo(() => (config.columns || []).slice(0, 8), [config.columns]);

  useEffect(() => {
    apiFetch('/api/v1/admin/data/meta')
      .then((result) => setMetadata(result.tables || {}))
      .catch((requestError) => setError(requestError.body?.error?.code || requestError.message));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [table, debouncedQuery, filters]);

  useEffect(() => {
    if (!metadata[table]) return;
    const params = new URLSearchParams({ page, limit: pageLimit, sort: sort || config.columns?.[0] || '', order });
    if (debouncedQuery) params.set('search', debouncedQuery);
    Object.entries(filters).forEach(([key, value]) => value && params.set(`filter_${key}`, value));
    setBusy(true);
    apiFetch(`/api/v1/admin/data/${table}?${params}`)
      .then((result) => {
        setRows(result.rows || []);
        setTotal(result.total || 0);
      })
      .catch((requestError) => setError(requestError.body?.error?.code || requestError.message))
      .finally(() => setBusy(false));
  }, [table, metadata, page, debouncedQuery, filters, sort, order]);

  async function openDetail(row, selectedTable = table) {
    setError('');
    try {
      const selectedConfig = metadata[selectedTable] || {};
      const result = await apiFetch(`/api/v1/admin/data/${selectedTable}/${row.id || row.code}`);
      setDetail(result.record);
      setDraft(initialDraft(selectedConfig.editable, result.record));
      setDrawer('detail');
    } catch (requestError) {
      setError(requestError.body?.error?.code || requestError.message);
    }
  }

  function openCreate() {
    setDetail(null);
    setDraft(initialDraft(config.create));
    setDrawer('create');
  }

  async function saveRecord(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const path = drawer === 'create' ? `/api/v1/admin/data/${table}` : `/api/v1/admin/data/${table}/${detail.id || detail.code}`;
      await apiFetch(path, { method: drawer === 'create' ? 'POST' : 'PATCH', body: JSON.stringify(draft) });
      setNotice(drawer === 'create' ? 'Record created.' : 'Record updated.');
      setDrawer(null);
      setDetail(null);
      await reload();
    } catch (requestError) {
      setError(requestError.body?.error?.code || requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteRecord(row, bulk = false) {
    const expected = config.deleteConfirmation === 'CASE_REF' ? row.case_ref : config.deleteConfirmation === 'DRAFT_ONLY' ? 'DELETE_DRAFT' : 'DELETE_RECORD';
    const prompt = config.deleteConfirmation === 'CASE_REF'
      ? `This permanently deletes ${row.case_ref} and its dependent records. Type the case reference to confirm.`
      : `Permanently delete this ${config.label?.toLowerCase() || 'record'}? Type ${expected} to confirm.`;
    const confirmation = window.prompt(prompt);
    if (confirmation !== expected) return;
    try {
      await apiFetch(`/api/v1/admin/data/${table}/${row.id || row.code}`, { method: 'DELETE', body: JSON.stringify({ confirmation }) });
      setNotice('Record deleted.');
      if (!bulk) setDrawer(null);
      await reload();
    } catch (requestError) {
      setError(requestError.body?.error?.code || requestError.message);
    }
  }

  async function deleteSelected() {
    if (!selectedRows.length || !config.canDelete) return;
    const confirmation = window.prompt(`This will permanently delete ${selectedRows.length} selected ${config.label?.toLowerCase() || 'records'}. Type DELETE_SELECTED to confirm.`);
    if (confirmation !== 'DELETE_SELECTED') return;
    setBusy(true);
    setError('');
    let deleted = 0;
    const failures = [];
    try {
      for (const row of selectedRows) {
        const expected = config.deleteConfirmation === 'CASE_REF' ? row.case_ref : config.deleteConfirmation === 'DRAFT_ONLY' ? 'DELETE_DRAFT' : 'DELETE_RECORD';
        try {
          await apiFetch(`/api/v1/admin/data/${table}/${row.id || row.code}`, { method: 'DELETE', body: JSON.stringify({ confirmation: expected }) });
          deleted += 1;
        } catch (requestError) {
          failures.push(requestError.body?.error?.code || requestError.message);
        }
      }
      setNotice(`${deleted} of ${selectedRows.length} selected record${selectedRows.length === 1 ? '' : 's'} deleted.`);
      if (failures.length) setError(`${failures.length} deletion${failures.length === 1 ? '' : 's'} failed: ${failures.join(', ')}`);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    const params = new URLSearchParams({ page, limit: pageLimit, sort: sort || config.columns?.[0] || '', order });
    if (debouncedQuery) params.set('search', debouncedQuery);
    Object.entries(filters).forEach(([key, value]) => value && params.set(`filter_${key}`, value));
    const result = await apiFetch(`/api/v1/admin/data/${table}?${params}`);
    setRows(result.rows || []);
    setTotal(result.total || 0);
    setSelected(new Set());
  }

  async function exportAll() {
    const params = new URLSearchParams({ limit: 20000 });
    if (debouncedQuery) params.set('search', debouncedQuery);
    Object.entries(filters).forEach(([key, value]) => value && params.set(`filter_${key}`, value));
    const response = await apiFetchRaw(`/api/v1/admin/data/${table}/export?${params}`);
    if (!response.ok) throw new Error(`Export failed (${response.status})`);
    downloadText(await response.text(), `${table}-export.csv`);
  }

  function exportSelected() {
    const selectedRows = rows.filter((row) => selected.has(row.id || row.code));
    downloadText(csvFromRows(selectedRows), `${table}-selected.csv`);
    setNotice('Selected records exported.');
  }

  async function searchGlobal(value) {
    setGlobalQuery(value);
    if (value.trim().length < 3) {
      setGlobalResults({});
      return;
    }
    try {
      const result = await apiFetch(`/api/v1/admin/data/search/global?q=${encodeURIComponent(value)}`);
      setGlobalResults(result.groups || {});
    } catch (requestError) {
      setError(requestError.body?.error?.code || requestError.message);
    }
  }

  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id || row.code));
  const selectedRows = rows.filter((row) => selected.has(row.id || row.code));

  return <div className="data-centre">
    <aside className="data-centre-nav">
      <div className="data-centre-nav-title">Data Management Centre</div>
      {GROUPS.map((group) => <div className="data-centre-group" key={group.label}>
        <div className="data-centre-group-label">{group.label}</div>
        {group.items.map(([key, label]) => <button key={key} className={`data-centre-nav-item ${table === key ? 'active' : ''}`} onClick={() => { setTable(key); setQuery(''); setFilters({}); }}>{label}</button>)}
      </div>)}
    </aside>
    <section className="data-centre-main">
      <div className="data-centre-global">
        <input value={globalQuery} onChange={(event) => searchGlobal(event.target.value)} placeholder="Search across all data..." aria-label="Global data search" />
        {Object.keys(globalResults).length > 0 && <div className="data-centre-search-results">{Object.entries(globalResults).map(([key, result]) => <div key={key}><strong>{result.label} ({result.rows.length})</strong>{result.rows.map((row) => <button key={row.id || row.code} onClick={() => { setTable(key); setGlobalResults({}); setGlobalQuery(''); openDetail(row, key); }}>{displayValue(row.name || row.legal_name || row.case_ref || row.event_type || row.id)}</button>)}</div>)}</div>}
      </div>
      <div className="data-centre-heading">
        <div><span className="section-eyebrow">SUPER_ADMIN only</span><h2>{config.label || 'Data Management Centre'}</h2><p>Cross-tenant operational records with explicit audit and immutability controls.</p></div>
        <div className="data-centre-actions"><button className="admin-button" onClick={() => reload()}>Refresh</button><button className="admin-button" onClick={() => exportAll()}>Export all CSV</button>{config.create?.length > 0 && <button className="admin-button primary" onClick={openCreate}>Add new</button>}</div>
      </div>
      {error && <div className="admin-alert danger">{error}<button onClick={() => setError('')}>×</button></div>}
      {notice && <div className="admin-alert success">{notice}<button onClick={() => setNotice('')}>×</button></div>}
      <div className="data-centre-toolbar">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${config.label?.toLowerCase() || 'records'}...`} />
        {(config.filters || []).map((filter) => <input key={filter} value={filters[filter] || ''} onChange={(event) => setFilters((current) => ({ ...current, [filter]: event.target.value }))} placeholder={titleCase(filter)} />)}
        <span className="data-centre-count">{busy ? 'Loading…' : `Showing ${total ? ((page - 1) * pageLimit) + 1 : 0}-${Math.min(page * pageLimit, total)} of ${total}`}</span>
      </div>
      {selectedRows.length > 0 && <div className="data-centre-bulk"><strong>{selectedRows.length} selected</strong><button onClick={exportSelected}>Export selected CSV</button>{config.canDelete && <button className="danger-text" onClick={deleteSelected} disabled={busy}>Delete selected</button>}</div>}
      {config.immutable && <div className="context-banner">Read only — this is an immutable compliance record.</div>}
      {config.immutableDelete && <div className="context-banner">Cannot be deleted — regulatory record.</div>}
      <div className="table-wrap data-centre-table-wrap"><table className="admin-table data-centre-table"><thead><tr><th><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id || row.code)))} aria-label="Select all rows" /></th>{visibleColumns.map((column) => <th key={column}><button onClick={() => { setSort(column); setOrder((current) => sort === column && current === 'asc' ? 'desc' : 'asc'); }}>{titleCase(column)} {sort === column ? (order === 'asc' ? '↑' : '↓') : ''}</button></th>)}</tr></thead><tbody>{rows.length ? rows.map((row) => { const rowId = row.id || row.code; return <tr key={rowId} className="clickable-row" onClick={() => openDetail(row)}><td onClick={(event) => event.stopPropagation()}><input type="checkbox" checked={selected.has(rowId)} onChange={() => setSelected((current) => { const next = new Set(current); if (next.has(rowId)) next.delete(rowId); else next.add(rowId); return next; })} aria-label={`Select ${rowId}`} /></td>{visibleColumns.map((column) => <td key={column} title={displayValue(row[column])}>{displayValue(row[column])}</td>)}</tr>; }) : <tr><td colSpan={visibleColumns.length + 1}><div className="empty-state"><strong>No records found</strong><span>Try a different search or filter.</span></div></td></tr>}</tbody></table></div>
      <div className="data-centre-pagination"><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {pageCount}</span><button disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</button></div>
    </section>
    {drawer && <div className="drawer-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setDrawer(null)}><aside className="drawer drawer-wide"><div className="drawer-header"><div><span className="section-eyebrow">{drawer === 'create' ? 'Create record' : 'Record detail'}</span><h2>{drawer === 'create' ? `Add ${config.label}` : displayValue(detail?.name || detail?.legal_name || detail?.case_ref || detail?.code || detail?.id)}</h2></div><button className="icon-button" onClick={() => setDrawer(null)}>×</button></div><div className="drawer-body">
       {drawer === 'detail' && config.immutable && <div className="context-banner">Immutable record — editing and deletion are disabled.</div>}
      {drawer === 'detail' && detail && <div className="data-centre-detail-grid">{Object.entries(detail).filter(([key]) => !['names', 'identifiers', 'screening_matches', 'parties', 'screening_results', 'audit_events', 'case_history', 'screening_history', 'performance'].includes(key)).map(([key, value]) => <div key={key}><span>{titleCase(key)}</span><strong>{displayValue(value)}</strong></div>)}</div>}
      {drawer === 'detail' && detail?.performance && <div className="drawer-section"><h3>Performance</h3><pre className="data-centre-json">{JSON.stringify(detail.performance, null, 2)}</pre></div>}
      {drawer === 'detail' && detail?.audit_events && <div className="drawer-section"><h3>Audit trail</h3><pre className="data-centre-json">{JSON.stringify(detail.audit_events, null, 2)}</pre></div>}
       {drawer === 'detail' && !config.immutable && config.editable?.length > 0 && <form className="drawer-form" onSubmit={saveRecord}><h3>Edit fields</h3>{config.editable.map((field) => <label className="admin-field" key={field}><span>{titleCase(field)}</span><textarea className="admin-input data-centre-field" value={displayValue(draft[field])} onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))} /></label>)}<div className="drawer-actions"><button className="admin-button primary" disabled={busy}>Save changes</button>{config.canDelete && <button type="button" className="admin-button danger" onClick={() => deleteRecord(detail)}>Delete</button>}</div></form>}
      {drawer === 'create' && <form className="drawer-form" onSubmit={saveRecord}>{(config.create || []).map((field) => <label className="admin-field" key={field}><span>{titleCase(field)}</span><textarea className="admin-input data-centre-field" value={displayValue(draft[field])} onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))} /></label>)}<div className="drawer-actions"><button type="submit" className="admin-button primary" disabled={busy}>Create record</button></div></form>}
    </div></aside></div>}
  </div>;
}
