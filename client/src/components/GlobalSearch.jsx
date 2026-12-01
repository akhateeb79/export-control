import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { Icon } from './Ui';

function resultPath(item) {
  if (item.type === 'CASE') return `/cases/${item.id}`;
  if (item.type === 'PARTY') return `/parties/${item.id}/risk`;
  if (item.type === 'DOCUMENT' && item.case_id) return `/cases/${item.case_id}`;
  return '/documents';
}

export default function GlobalSearch() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open || query.trim().length < 2) { setResults([]); setCursor(-1); return undefined; }
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const response = await apiFetch(`/api/v1/features/search?q=${encodeURIComponent(query)}`);
        setResults(response.results || []);
        setCursor(-1);
      } catch { setResults([]); }
      finally { setBusy(false); }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((c) => Math.max(c - 1, -1)); }
    else if (event.key === 'Enter' && cursor >= 0 && results[cursor]) {
      setOpen(false); setQuery('');
      navigate(resultPath(results[cursor]));
    }
  }

  if (!open) return (
    <button
      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-muted)', fontSize: 12, cursor: 'pointer' }}
      onClick={() => setOpen(true)}
    >
      <Icon name="search" size={14} />
      <span>Search</span>
      <kbd style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>⌘K</kbd>
    </button>
  );

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'start center', background: 'rgba(10,14,23,0.85)', backdropFilter: 'blur(4px)', padding: '12vh 16px 16px' }}
      role="dialog" aria-modal="true" aria-label="Global search"
    >
      <button style={{ position: 'absolute', inset: 0, cursor: 'default', background: 'transparent', border: 'none' }} aria-label="Close search" onClick={() => { setOpen(false); setQuery(''); }} />
      <section style={{ position: 'relative', width: '100%', maxWidth: 640, borderRadius: 14, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', boxShadow: '0 24px 64px rgba(0,0,0,0.6)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--cd-border-default)', padding: '12px 16px' }}>
          <Icon name="search" size={16} style={{ color: 'var(--cd-text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search cases, parties, and documents…"
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', fontSize: 14, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-sans)' }}
          />
          <kbd style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', flexShrink: 0 }}>ESC</kbd>
        </div>
        <div style={{ maxHeight: '55vh', overflowY: 'auto', padding: 6 }}>
          {busy && <p style={{ padding: '16px 12px', fontSize: 12, color: 'var(--cd-text-muted)' }}>Searching…</p>}
          {!busy && query.trim().length >= 2 && !results.length && (
            <p style={{ padding: '16px 12px', fontSize: 12, color: 'var(--cd-text-muted)' }}>No matching records.</p>
          )}
          {results.map((item, i) => (
            <button
              key={`${item.type}-${item.id}`}
              onClick={() => { setOpen(false); setQuery(''); navigate(resultPath(item)); }}
              style={{
                display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between',
                padding: '10px 12px', borderRadius: 8, border: 'none', cursor: 'pointer', textAlign: 'left',
                background: cursor === i ? 'var(--cd-bg-surface-raised)' : 'transparent',
              }}
            >
              <span>
                <strong style={{ display: 'block', fontSize: 13, color: 'var(--cd-text-primary)' }}>{item.label}</strong>
                <span style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>{item.type.replace('_', ' ')} · {item.detail || '—'}</span>
              </span>
              <span style={{ fontSize: 11, color: 'var(--cd-accent-blue)', fontFamily: 'var(--cd-font-mono)', flexShrink: 0, marginLeft: 12 }}>Open →</span>
            </button>
          ))}
          {results.length > 0 && (
            <div style={{ padding: '8px 12px 4px', display: 'flex', gap: 16, borderTop: '1px solid var(--cd-border-subtle)', marginTop: 4 }}>
              {[['↑↓', 'Navigate'], ['↵', 'Open'], ['ESC', 'Close']].map(([key, label]) => (
                <span key={key} style={{ fontSize: 10, color: 'var(--cd-text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <kbd style={{ padding: '1px 5px', borderRadius: 3, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface-raised)', fontFamily: 'var(--cd-font-mono)' }}>{key}</kbd>
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
