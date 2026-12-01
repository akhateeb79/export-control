import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, apiFetchRaw } from '../../lib/api';

const REASONS = ['NS', 'MT', 'AT', 'RS', 'CC', 'EI', 'SI'];
const OPERATORS = ['GT', 'GTE', 'LT', 'LTE', 'EQ', 'RANGE'];
const EMPTY_ENTRY = {
  eccn_code: '',
  description: '',
  category: '0',
  group: 'A',
  reasons_for_control: [],
  effective_date: new Date().toISOString().slice(0, 10),
  status: 'ACTIVE'
};
const EMPTY_PARAMETER = { name: '', operator: 'GTE', value: '', unit: '', notes: '' };

function Icon({ name, size = 16 }) {
  const paths = {
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    download: <><path d="M12 3v12m-5-5 5 5 5-5M5 21h14" /></>,
    upload: <><path d="M12 21V9m-5 5 5-5 5 5M5 3h14" /></>,
    refresh: <><path d="M20 11a8 8 0 1 0 1 4" /><path d="M20 4v7h-7" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    database: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>,
    box: <><path d="m12 3 8 4-8 4-8-4 8-4Z" /><path d="m4 7 8 4 8-4v10l-8 4-8-4V7Z" /></>,
    warning: <><path d="M12 3 2.5 20h19L12 3Z" /><path d="M12 9v5m0 3h.01" /></>,
    history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>
  };
  return <svg className="admin-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.database}</svg>;
}

function Badge({ children, tone }) {
  const value = String(children || '—');
  const resolvedTone = tone || (['ACTIVE', 'CLASSIFIED', 'EAR99', 'ADDED'].includes(value.toUpperCase())
    ? 'success'
    : ['RETIRED', 'FAILED', 'SKIPPED'].includes(value.toUpperCase()) ? 'neutral' : 'warning');
  return <span className={`status-badge ${resolvedTone}`}><span className="status-dot" />{value.replaceAll('_', ' ')}</span>;
}

function Button({ children, icon, variant = 'secondary', onClick, type = 'button', disabled = false }) {
  return <button type={type} className={`admin-button ${variant}`} onClick={onClick} disabled={disabled}>{icon && <Icon name={icon} size={14} />}{children}</button>;
}

function Drawer({ title, eyebrow, onClose, children, wide = false }) {
  return <div className="drawer-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <aside className={`drawer ${wide ? 'drawer-wide' : ''}`}>
      <div className="drawer-header"><div><div className="section-eyebrow">{eyebrow}</div><h2>{title}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
      <div className="drawer-body">{children}</div>
    </aside>
  </div>;
}

function Field({ label, children, wide = false }) {
  return <label className={`admin-field ${wide ? 'field-wide' : ''}`}><span>{label}</span>{children}</label>;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function ErrorNotice({ error, notice, onClear }) {
  if (!error && !notice) return null;
  return <div className={`admin-alert ${error ? 'danger' : 'success'}`}><Icon name={error ? 'warning' : 'database'} /><span>{error || notice}</span><button onClick={onClear}><Icon name="close" size={13} /></button></div>;
}

function DataTable({ columns, rows, onRowClick, rowClassName }) {
  return <div className="table-wrap"><table className="admin-table"><thead><tr>{columns.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead><tbody>
    {rows.length ? rows.map((row, index) => <tr key={row.id || `${row.eccn_code}-${index}`} className={`${onRowClick ? 'clickable-row' : ''} ${rowClassName?.(row) || ''}`} onClick={() => onRowClick?.(row)}>
      {columns.map(([key, , render]) => <td key={key}>{render ? render(row) : row[key] ?? '—'}</td>)}
    </tr>) : <tr><td colSpan={columns.length}><div className="empty-state"><div className="empty-mark"><Icon name="database" size={20} /></div><strong>No records found</strong><span>Try changing the current search or filters.</span></div></td></tr>}
  </tbody></table></div>;
}

export default function ProductECCN() {
  const [tab, setTab] = useState('eccn');
  const [entries, setEntries] = useState([]);
  const [products, setProducts] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [group, setGroup] = useState('');
  const [status, setStatus] = useState('');
  const [tenant, setTenant] = useState('');
  const [productStatus, setProductStatus] = useState('');
  const [drawer, setDrawer] = useState(null);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [entryForm, setEntryForm] = useState(EMPTY_ENTRY);
  const [parameters, setParameters] = useState([]);
  const [newParameter, setNewParameter] = useState(EMPTY_PARAMETER);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [productHistory, setProductHistory] = useState([]);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [importState, setImportState] = useState(null);
  const fileInput = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'eccn') {
        const params = new URLSearchParams({ limit: '5000' });
        if (query) params.set('q', query);
        if (category) params.set('category', category);
        if (group) params.set('group', group);
        if (status) params.set('status', status);
        const result = await apiFetch(`/api/v1/admin/eccn?${params}`);
        setEntries(result.entries || []);
      } else {
        const params = new URLSearchParams({ limit: '5000' });
        if (query) params.set('q', query);
        if (tenant) params.set('tenant_id', tenant);
        if (productStatus) params.set('status', productStatus);
        const result = await apiFetch(`/api/v1/admin/products?${params}`);
        setProducts(result.products || []);
      }
    } catch (requestError) {
      setError(requestError.body?.error?.message || requestError.body?.error?.code || requestError.message);
    } finally {
      setLoading(false);
    }
  }, [category, group, productStatus, query, status, tab, tenant]);

  useEffect(() => {
    const timeout = window.setTimeout(load, 180);
    return () => window.clearTimeout(timeout);
  }, [load]);

  useEffect(() => {
    apiFetch('/api/v1/admin/tenants?limit=500')
      .then((result) => setTenants(result.tenants || []))
      .catch(() => {});
  }, []);

  async function run(operation, message, { close = false } = {}) {
    setError('');
    setNotice('');
    try {
      const result = await operation();
      setNotice(message);
      if (close) setDrawer(null);
      await load();
      return result;
    } catch (requestError) {
      setError(requestError.body?.error?.message || requestError.body?.error?.code || requestError.message);
      return null;
    }
  }

  async function openEntry(entry) {
    setSelectedEntry(entry);
    setEntryForm({
      eccn_code: entry.eccn_code,
      description: entry.description,
      category: String(entry.category),
      group: entry.group,
      reasons_for_control: entry.reasons_for_control || [],
      effective_date: String(entry.effective_date || '').slice(0, 10),
      status: entry.status
    });
    setDrawer('entry');
    setParameters([]);
    try {
      const result = await apiFetch(`/api/v1/admin/eccn/${encodeURIComponent(entry.id)}/parameters`);
      setParameters(result.parameters || []);
    } catch (requestError) {
      setError(requestError.body?.error?.code || requestError.message);
    }
  }

  function openNewEntry() {
    setSelectedEntry(null);
    setEntryForm({ ...EMPTY_ENTRY, reasons_for_control: [] });
    setParameters([]);
    setDrawer('entry');
  }

  async function saveEntry(event) {
    event.preventDefault();
    const payload = { ...entryForm, category: Number(entryForm.category) };
    const path = selectedEntry ? `/api/v1/admin/eccn/${encodeURIComponent(selectedEntry.id)}` : '/api/v1/admin/eccn';
    const method = selectedEntry ? 'PATCH' : 'POST';
    const result = await run(() => apiFetch(path, { method, body: JSON.stringify(payload) }), selectedEntry ? 'ECCN entry updated.' : 'ECCN entry created.', { close: true });
    if (result) setSelectedEntry(null);
  }

  function toggleReason(reason) {
    setEntryForm((current) => ({
      ...current,
      reasons_for_control: current.reasons_for_control.includes(reason)
        ? current.reasons_for_control.filter((item) => item !== reason)
        : [...current.reasons_for_control, reason]
    }));
  }

  async function refreshParameters() {
    try {
      const result = await apiFetch(`/api/v1/admin/eccn/${encodeURIComponent(selectedEntry.id)}/parameters`);
      setParameters(result.parameters || []);
    } catch (requestError) {
      setError(requestError.body?.error?.message || requestError.body?.error?.code || requestError.message);
    }
  }

  async function saveParameter(parameter) {
    const result = await run(
      () => apiFetch(`/api/v1/admin/eccn/${encodeURIComponent(selectedEntry.id)}/parameters/${parameter.id}`, { method: 'PATCH', body: JSON.stringify(parameter) }),
      'Parameter updated.'
    );
    if (result) await refreshParameters();
  }

  async function addParameter(event) {
    event.preventDefault();
    const result = await run(
      () => apiFetch(`/api/v1/admin/eccn/${encodeURIComponent(selectedEntry.id)}/parameters`, { method: 'POST', body: JSON.stringify(newParameter) }),
      'Parameter added.'
    );
    if (result) {
      setNewParameter(EMPTY_PARAMETER);
      await refreshParameters();
    }
  }

  async function retireParameter(parameter) {
    if (!window.confirm(`Retire parameter "${parameter.name}"? It will remain in history.`)) return;
    const result = await run(
      () => apiFetch(`/api/v1/admin/eccn/${encodeURIComponent(selectedEntry.id)}/parameters/${parameter.id}`, { method: 'DELETE' }),
      'Parameter retired.'
    );
    if (result) await refreshParameters();
  }

  async function retireEntry() {
    const result = await run(
      () => apiFetch(`/api/v1/admin/eccn/${encodeURIComponent(selectedEntry.id)}`, { method: 'DELETE' }),
      'ECCN entry retired.',
      { close: true }
    );
    if (result) {
      setConfirmRetire(false);
      setSelectedEntry(null);
    }
  }

  async function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLoading(true);
    setError('');
    try {
      const csv = await file.text();
      const preview = await apiFetch('/api/v1/admin/eccn/import/preview', { method: 'POST', body: JSON.stringify({ csv }) });
      setImportState({ csv, ...preview, result: null, fileName: file.name });
      setDrawer('import');
    } catch (requestError) {
      setError(requestError.body?.error?.message || requestError.body?.error?.code || requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function confirmImport() {
    const result = await run(
      () => apiFetch('/api/v1/admin/eccn/import', { method: 'POST', body: JSON.stringify({ csv: importState.csv }) }),
      'CCL update imported.'
    );
    if (result) setImportState((current) => ({ ...current, result: result.counts }));
  }

  async function exportEntries() {
    setError('');
    try {
      const response = await apiFetchRaw('/api/v1/admin/eccn/export');
      if (!response.ok) throw new Error(`Export failed (${response.status})`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'eccn-knowledge-base.csv';
      link.click();
      URL.revokeObjectURL(url);
      setNotice('ECCN knowledge base exported.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function openProduct(product) {
    setDrawer('product');
    setSelectedProduct(product);
    setProductHistory([]);
    try {
      const result = await apiFetch(`/api/v1/admin/products/${product.id}`);
      setSelectedProduct(result.product);
      setProductHistory(result.classification_history || []);
    } catch (requestError) {
      setError(requestError.body?.error?.code || requestError.message);
    }
  }

  const parameterCounts = useMemo(() => ({
    active: parameters.filter((item) => item.status === 'ACTIVE').length,
    retired: parameters.filter((item) => item.status === 'RETIRED').length
  }), [parameters]);

  return <div className="product-eccn page-stack">
    <ErrorNotice error={error} notice={notice} onClear={() => { setError(''); setNotice(''); }} />
    <div className="tabs" role="tablist">
      <button className={`tab ${tab === 'eccn' ? 'active' : ''}`} onClick={() => { setTab('eccn'); setQuery(''); }}>ECCN Knowledge Base</button>
      <button className={`tab ${tab === 'products' ? 'active' : ''}`} onClick={() => { setTab('products'); setQuery(''); }}>Products</button>
    </div>

    {tab === 'eccn' ? <>
      <div className="toolbar eccn-toolbar">
        <div className="toolbar-search wide"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search ECCN, description, or category..." /></div>
        <select className="admin-select" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{Array.from({ length: 10 }, (_, value) => <option key={value} value={value}>Category {value}</option>)}</select>
        <select className="admin-select" value={group} onChange={(event) => setGroup(event.target.value)}><option value="">All groups</option>{['A', 'B', 'C', 'D', 'E'].map((value) => <option key={value} value={value}>Group {value}</option>)}</select>
        <select className="admin-select" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="RETIRED">Retired</option></select>
        <div className="toolbar-spacer" />
        <input ref={fileInput} className="visually-hidden" type="file" accept=".csv,text/csv" onChange={handleImportFile} />
        <Button icon="upload" onClick={() => fileInput.current?.click()}>Import CCL Update</Button>
        <Button icon="download" onClick={exportEntries}>Export</Button>
        <Button variant="primary" icon="plus" onClick={openNewEntry}>Add ECCN Entry</Button>
      </div>
      <section className="dashboard-panel">
        <div className="section-header"><div><div className="section-eyebrow">Commerce Control List</div><h2>ECCN entries</h2><p>{entries.length} entries in the active knowledge-base version</p></div><span className="last-updated"><i className={loading ? 'spinning' : ''} />{loading ? 'Updating' : 'Current'}</span></div>
        <DataTable
          rows={entries}
          onRowClick={openEntry}
          rowClassName={(row) => row.status === 'RETIRED' ? 'retired-row' : ''}
          columns={[
            ['eccn_code', 'ECCN Code', (row) => <strong className="mono-link">{row.eccn_code}</strong>],
            ['category', 'Category'],
            ['group', 'Group'],
            ['description', 'Description'],
            ['parameters_count', 'Parameters', (row) => <span className="number-chip">{row.parameters_count || 0}</span>],
            ['reasons_for_control', 'Controls', (row) => <div className="control-chips">{(row.reasons_for_control || []).map((reason) => <span key={reason}>{reason}</span>)}</div>],
            ['status', 'Status', (row) => <Badge>{row.status}</Badge>],
            ['last_updated', 'Last Updated', (row) => formatDate(row.last_updated)]
          ]}
        />
      </section>
    </> : <>
      <div className="toolbar">
        <div className="toolbar-search wide"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search product name or ECCN..." /></div>
        <select className="admin-select" value={tenant} onChange={(event) => setTenant(event.target.value)}><option value="">All tenants</option>{tenants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select className="admin-select" value={productStatus} onChange={(event) => setProductStatus(event.target.value)}><option value="">All classifications</option><option value="UNCLASSIFIED">Unclassified</option><option value="CLASSIFIED">Classified</option><option value="EAR99">EAR99</option><option value="NEEDS_HUMAN_REVIEW">Needs review</option><option value="FAILED">Failed</option></select>
        <div className="toolbar-spacer" /><Button icon="refresh" onClick={load}>Refresh</Button>
      </div>
      <div className="context-banner"><Icon name="box" /><span>Products are owned by their tenant workspaces. Platform administrators have read-only visibility here.</span></div>
      <section className="dashboard-panel">
        <div className="section-header"><div><div className="section-eyebrow">Cross-tenant catalogue</div><h2>Products</h2><p>{products.length} products visible across the platform</p></div></div>
        <DataTable
          rows={products}
          onRowClick={openProduct}
          columns={[
            ['name', 'Product Name', (row) => <div className="product-name-cell"><strong>{row.name}</strong><small>{row.part_number || 'No part number'}</small></div>],
            ['tenant_name', 'Tenant'],
            ['eccn', 'ECCN Assigned', (row) => <strong className="mono-link">{row.eccn || (row.status === 'EAR99' ? 'EAR99' : 'Unassigned')}</strong>],
            ['classification_confidence', 'Confidence', (row) => row.classification_confidence == null ? '—' : <span className="confidence-value">{Number(row.classification_confidence).toFixed(1)}%</span>],
            ['last_classified', 'Last Classified', (row) => formatDate(row.last_classified)],
            ['status', 'Status', (row) => <Badge>{row.status}</Badge>]
          ]}
        />
      </section>
    </>}

    {drawer === 'entry' && <Drawer wide eyebrow="ECCN knowledge base" title={selectedEntry ? entryForm.eccn_code : 'Add ECCN Entry'} onClose={() => setDrawer(null)}>
      <form className="drawer-form" onSubmit={saveEntry}>
        <div className="eccn-form-grid">
          <Field label="ECCN code"><input className="admin-input mono-input" required value={entryForm.eccn_code} onChange={(event) => setEntryForm({ ...entryForm, eccn_code: event.target.value.toUpperCase() })} /></Field>
          <Field label="Category"><select className="admin-select full" value={entryForm.category} onChange={(event) => setEntryForm({ ...entryForm, category: event.target.value })}>{Array.from({ length: 10 }, (_, value) => <option key={value}>{value}</option>)}</select></Field>
          <Field label="Group"><select className="admin-select full" value={entryForm.group} onChange={(event) => setEntryForm({ ...entryForm, group: event.target.value })}>{['A', 'B', 'C', 'D', 'E'].map((value) => <option key={value}>{value}</option>)}</select></Field>
          <Field label="Effective date"><input className="admin-input" type="date" required value={entryForm.effective_date} onChange={(event) => setEntryForm({ ...entryForm, effective_date: event.target.value })} /></Field>
          <Field label="Status"><select className="admin-select full" value={entryForm.status} onChange={(event) => setEntryForm({ ...entryForm, status: event.target.value })}><option value="ACTIVE">Active</option><option value="RETIRED">Retired</option></select></Field>
          <Field label="Description" wide><textarea className="admin-input code-input" rows="4" required value={entryForm.description} onChange={(event) => setEntryForm({ ...entryForm, description: event.target.value })} /></Field>
          <Field label="Reasons for control" wide><div className="reason-grid">{REASONS.map((reason) => <label key={reason} className={entryForm.reasons_for_control.includes(reason) ? 'selected' : ''}><input type="checkbox" checked={entryForm.reasons_for_control.includes(reason)} onChange={() => toggleReason(reason)} /><span>{reason}</span></label>)}</div></Field>
        </div>
        <div className="drawer-actions">{selectedEntry?.status !== 'RETIRED' && <Button variant="danger" onClick={() => setConfirmRetire(true)}>Retire Entry</Button>}<span className="drawer-action-spacer" /><Button onClick={() => setDrawer(null)}>Cancel</Button><Button type="submit" variant="primary">Save Entry</Button></div>
      </form>

      {selectedEntry && <div className="drawer-section parameter-section">
        <div className="parameter-heading"><div><h3>Technical parameters</h3><p>{parameterCounts.active} active · {parameterCounts.retired} retired</p></div></div>
        <div className="parameter-list">
          {parameters.map((parameter, index) => <div className={`parameter-row ${parameter.status === 'RETIRED' ? 'retired' : ''}`} key={parameter.id}>
            <input className="admin-input" aria-label="Parameter name" value={parameter.name} disabled={parameter.status === 'RETIRED'} onChange={(event) => setParameters((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} />
            <select className="admin-select" aria-label="Operator" value={parameter.operator} disabled={parameter.status === 'RETIRED'} onChange={(event) => setParameters((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, operator: event.target.value } : item))}>{OPERATORS.map((operator) => <option key={operator}>{operator}</option>)}</select>
            <input className="admin-input" aria-label="Value" type="number" step="any" value={parameter.value ?? ''} disabled={parameter.status === 'RETIRED'} onChange={(event) => setParameters((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item))} />
            <input className="admin-input" aria-label="Unit" value={parameter.unit || ''} disabled={parameter.status === 'RETIRED'} onChange={(event) => setParameters((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, unit: event.target.value } : item))} />
            <input className="admin-input parameter-notes" aria-label="Notes" value={parameter.notes || ''} disabled={parameter.status === 'RETIRED'} onChange={(event) => setParameters((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, notes: event.target.value } : item))} />
            {parameter.status === 'ACTIVE' ? <div className="parameter-actions"><button type="button" onClick={() => saveParameter(parameter)}>Save</button><button type="button" className="danger" onClick={() => retireParameter(parameter)}>Retire</button></div> : <Badge>Retired</Badge>}
          </div>)}
        </div>
        <form className="parameter-row add-parameter" onSubmit={addParameter}>
          <input className="admin-input" required placeholder="Parameter name" value={newParameter.name} onChange={(event) => setNewParameter({ ...newParameter, name: event.target.value })} />
          <select className="admin-select" value={newParameter.operator} onChange={(event) => setNewParameter({ ...newParameter, operator: event.target.value })}>{OPERATORS.map((operator) => <option key={operator}>{operator}</option>)}</select>
          <input className="admin-input" required type="number" step="any" placeholder="Value" value={newParameter.value} onChange={(event) => setNewParameter({ ...newParameter, value: event.target.value })} />
          <input className="admin-input" placeholder="Unit" value={newParameter.unit} onChange={(event) => setNewParameter({ ...newParameter, unit: event.target.value })} />
          <input className="admin-input parameter-notes" placeholder="Notes" value={newParameter.notes} onChange={(event) => setNewParameter({ ...newParameter, notes: event.target.value })} />
          <Button type="submit" variant="primary" icon="plus">Add</Button>
        </form>
      </div>}
    </Drawer>}

    {drawer === 'import' && importState && <Drawer wide eyebrow="Bulk update" title="Import CCL Update" onClose={() => setDrawer(null)}>
      <div className="import-file-summary"><div className="metric-icon indigo"><Icon name="upload" /></div><div><strong>{importState.fileName}</strong><span>{importState.preview.length} parsed rows · {importState.version?.version_label}</span></div></div>
      <div className="import-counts">{Object.entries(importState.result || importState.counts).map(([key, value]) => <div key={key}><span>{key}</span><strong>{value}</strong></div>)}</div>
      {importState.result ? <div className="context-banner"><Icon name="database" /><span>Import complete. Added {importState.result.added}, updated {importState.result.updated}, skipped {importState.result.skipped}.</span></div> : <>
        <div className="context-banner"><Icon name="warning" /><span>Review the preview before confirming. Existing rows are updated only when the imported values differ.</span></div>
        <DataTable rows={importState.preview} columns={[
          ['row_number', 'Row'],
          ['eccn', 'ECCN', (row) => <strong className="mono-link">{row.eccn || 'Invalid'}</strong>],
          ['heading', 'Description'],
          ['category', 'Category'],
          ['product_group', 'Group'],
          ['import_status', 'Result', (row) => <Badge>{row.import_status}</Badge>],
          ['error', 'Notes']
        ]} />
      </>}
      <div className="drawer-actions"><Button onClick={() => setDrawer(null)}>{importState.result ? 'Close' : 'Cancel'}</Button>{!importState.result && <Button variant="primary" onClick={confirmImport}>Confirm Import</Button>}</div>
    </Drawer>}

    {drawer === 'product' && selectedProduct && <Drawer wide eyebrow="Tenant-owned product" title={selectedProduct.name} onClose={() => setDrawer(null)}>
      <div className="context-banner"><Icon name="box" /><span>Read-only platform view. Product changes must be made in the owning tenant workspace.</span></div>
      <div className="drawer-stat-grid">
        <div><span>Tenant</span><strong>{selectedProduct.tenant_name}</strong></div>
        <div><span>Part number</span><strong>{selectedProduct.part_number || '—'}</strong></div>
        <div><span>Origin</span><strong>{selectedProduct.origin_country || '—'}</strong></div>
        <div><span>Linked cases</span><strong>{selectedProduct.linked_cases_count || 0}</strong></div>
      </div>
      <div className="drawer-section"><h3>Product details</h3><p>{selectedProduct.description}</p>{selectedProduct.specifications && <pre className="specification-block">{JSON.stringify(selectedProduct.specifications, null, 2)}</pre>}</div>
      <div className="drawer-section"><h3>Classification history</h3><p>Every completed classification run, newest first.</p>
        <div className="classification-history">{productHistory.length ? productHistory.map((run) => <article key={run.id}>
          <div className="history-marker"><Icon name="history" size={14} /></div>
          <div className="history-copy"><div><strong>{run.eccn || (run.is_ear99 ? 'EAR99' : run.status)}</strong><Badge>{run.status}</Badge></div><p>{run.reasoning}</p><span>{formatDate(run.completed_at || run.created_at)} · {run.agent_code} {run.agent_version} · {Number(run.confidence).toFixed(1)}% confidence</span></div>
        </article>) : <div className="empty-state"><strong>No classification history</strong><span>This product has not been classified yet.</span></div>}</div>
      </div>
    </Drawer>}

    {confirmRetire && selectedEntry && <div className="confirm-backdrop"><div className="confirm-dialog"><div className="confirm-icon"><Icon name="warning" size={21} /></div><h3>Retire {selectedEntry.eccn_code}?</h3><p>The entry will stop participating in classification but will remain available in history and audit records.</p><div className="drawer-actions"><Button onClick={() => setConfirmRetire(false)}>Cancel</Button><Button variant="danger" onClick={retireEntry}>Retire Entry</Button></div></div></div>}
  </div>;
}