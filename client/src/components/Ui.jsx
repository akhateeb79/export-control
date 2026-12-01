'use strict';
import { useEffect, useState } from 'react';
import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';

/* ─── existing primitives (unchanged) ───────────────────── */

export function Icon({ name, size = 18, strokeWidth = 1.8 }) {
  const paths = {
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    alert: <><path d="M10.3 3.8 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 4h.01" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.4 1.4-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V20h-2v-.5a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L9 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H7v-2h.9a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L9 9l1.4-1.4.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V6h2v.5a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1L20 9l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.9v2h-.9a1.7 1.7 0 0 0-1.7 1Z" /></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.alert}</svg>;
}

export function EmptyState({ title, description, action }) {
  return <div className="empty-state rich-empty"><span className="empty-mark"><Icon name="check" size={16} /></span><strong>{title}</strong>{description && <span>{description}</span>}{action}</div>;
}

export function ErrorState({ message, onRetry }) {
  return <div className="callout callout-danger rich-error"><Icon name="alert" size={17} /><div><strong>We couldn't load this section</strong><p>{message || 'Please try again.'}</p>{onRetry && <button className="button-quiet" onClick={onRetry}>Try again</button>}</div></div>;
}

export function Skeleton({ rows = 3, className = '' }) {
  return <div className={`skeleton-stack ${className}`}>{Array.from({ length: rows }, (_, index) => <i key={index} />)}</div>;
}

export function RiskBadge({ value }) {
  const normalized = String(value || 'PENDING').toUpperCase();
  const tone = ['BLOCKED', 'CRITICAL', 'HIGH', 'CONFIRMED_HIT'].includes(normalized) ? 'danger' : ['MEDIUM', 'REVIEW_REQUIRED', 'SCREENING_REVIEW', 'POTENTIAL_HIT', 'PENDING', 'AWAITING_CECO_REVIEW'].includes(normalized) ? 'warning' : 'success';
  return <span className={`ui-badge ui-badge-${tone}`}>{normalized.replaceAll('_', ' ')}</span>;
}

export function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(timer);
  }, [toast, onClose]);
  if (!toast) return null;
  return <div className={`toast toast-${toast.tone || 'success'}`} role="status"><span>{toast.message}</span><button onClick={onClose} aria-label="Dismiss notification">×</button></div>;
}

/* ─── new shared primitives ──────────────────────────────── */

/* CdButton — primary / secondary / destructive / ghost */
export function CdButton({ variant = 'primary', size = 'md', disabled, busy, onClick, children, style, type = 'button' }) {
  const base = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
    fontFamily: 'var(--cd-font-sans)', fontWeight: 600, cursor: disabled || busy ? 'not-allowed' : 'pointer',
    border: '1px solid transparent', borderRadius: 8, transition: 'opacity 150ms',
    opacity: disabled || busy ? 0.5 : 1, whiteSpace: 'nowrap',
    fontSize: size === 'sm' ? 12 : size === 'lg' ? 14 : 13,
    padding: size === 'sm' ? '6px 12px' : size === 'lg' ? '12px 20px' : '9px 16px',
  };
  const variants = {
    primary:     { background: 'var(--cd-accent-primary)', color: '#fff', borderColor: 'var(--cd-accent-primary)' },
    secondary:   { background: 'var(--cd-bg-surface-raised)', color: 'var(--cd-text-primary)', borderColor: 'var(--cd-border-default)' },
    destructive: { background: 'rgba(248,113,113,0.12)', color: '#F87171', borderColor: 'rgba(248,113,113,0.4)' },
    ghost:       { background: 'transparent', color: 'var(--cd-text-secondary)', borderColor: 'transparent' },
    success:     { background: 'rgba(52,211,153,0.12)', color: '#34D399', borderColor: 'rgba(52,211,153,0.4)' },
  };
  return (
    <button type={type} disabled={disabled || busy} onClick={onClick} style={{ ...base, ...variants[variant], ...style }}>
      {busy ? <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.6s linear infinite' }} /> : null}
      {children}
    </button>
  );
}

/* CdCard — surface card with optional title */
export function CdCard({ title, children, style, titleRight }) {
  return (
    <div style={{ background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 12, overflow: 'hidden', ...style }}>
      {title && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--cd-border-subtle)' }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>{title}</span>
          {titleRight}
        </div>
      )}
      <div style={{ padding: 16 }}>{children}</div>
    </div>
  );
}

/* CdBadge — status chip */
const BADGE_TONES = {
  APPROVED: { color: 'var(--cd-status-approved-text)', bg: 'var(--cd-status-approved-bg)', border: 'var(--cd-status-approved-border)' },
  CLEAR: { color: 'var(--cd-status-approved-text)', bg: 'var(--cd-status-approved-bg)', border: 'var(--cd-status-approved-border)' },
  EAR99: { color: 'var(--cd-status-approved-text)', bg: 'var(--cd-status-approved-bg)', border: 'var(--cd-status-approved-border)' },
  CLASSIFIED: { color: 'var(--cd-status-approved-text)', bg: 'var(--cd-status-approved-bg)', border: 'var(--cd-status-approved-border)' },
  BLOCKED: { color: 'var(--cd-status-blocked-text)', bg: 'var(--cd-status-blocked-bg)', border: 'var(--cd-status-blocked-border)' },
  FAILED: { color: 'var(--cd-status-blocked-text)', bg: 'var(--cd-status-blocked-bg)', border: 'var(--cd-status-blocked-border)' },
  CONFIRMED_HIT: { color: 'var(--cd-status-blocked-text)', bg: 'var(--cd-status-blocked-bg)', border: 'var(--cd-status-blocked-border)' },
  HIGH: { color: 'var(--cd-status-blocked-text)', bg: 'var(--cd-status-blocked-bg)', border: 'var(--cd-status-blocked-border)' },
  PENDING: { color: 'var(--cd-status-pending-text)', bg: 'var(--cd-status-pending-bg)', border: 'var(--cd-status-pending-border)' },
  SCREENING: { color: 'var(--cd-status-pending-text)', bg: 'var(--cd-status-pending-bg)', border: 'var(--cd-status-pending-border)' },
  SCREENING_REVIEW: { color: 'var(--cd-status-pending-text)', bg: 'var(--cd-status-pending-bg)', border: 'var(--cd-status-pending-border)' },
  REVIEW_REQUIRED: { color: 'var(--cd-status-review-text)', bg: 'var(--cd-status-review-bg)', border: 'var(--cd-status-review-border)' },
  AWAITING_CECO_REVIEW: { color: 'var(--cd-status-ceco-text)', bg: 'var(--cd-status-ceco-bg)', border: 'var(--cd-status-ceco-border)' },
  POTENTIAL_HIT: { color: 'var(--cd-status-pending-text)', bg: 'var(--cd-status-pending-bg)', border: 'var(--cd-status-pending-border)' },
  MEDIUM: { color: 'var(--cd-status-pending-text)', bg: 'var(--cd-status-pending-bg)', border: 'var(--cd-status-pending-border)' },
  LOW: { color: 'var(--cd-status-approved-text)', bg: 'var(--cd-status-approved-bg)', border: 'var(--cd-status-approved-border)' },
  PENDING_DECISION: { color: 'var(--cd-status-ai-text)', bg: 'var(--cd-status-ai-bg)', border: 'var(--cd-status-ai-border)' },
  DRAFT: { color: 'var(--cd-text-muted)', bg: 'var(--cd-bg-surface-raised)', border: 'var(--cd-border-default)' },
};
export function CdBadge({ value, label, style }) {
  const key = String(value || '').toUpperCase();
  const tone = BADGE_TONES[key] || { color: 'var(--cd-text-muted)', bg: 'var(--cd-bg-surface-raised)', border: 'var(--cd-border-default)' };
  const display = label || key.replace(/_/g, ' ');
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', padding: '2px 8px', borderRadius: 6,
      fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', fontFamily: 'var(--cd-font-mono)',
      color: tone.color, background: tone.bg, border: `1px solid ${tone.border}`, ...style,
    }}>{display}</span>
  );
}

/* CdKpi — metric card for dashboard strips */
export function CdKpi({ label, value, sub, tone }) {
  const toneColor = tone === 'danger' ? '#F87171' : tone === 'warning' ? '#FBBF24' : tone === 'success' ? '#34D399' : 'var(--cd-text-primary)';
  return (
    <div style={{ background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 12, padding: '16px 20px', flex: '1 1 160px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color: toneColor, fontFamily: 'var(--cd-font-mono)', lineHeight: 1.1 }}>{value ?? '—'}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

/* CdTabs — tab strip */
export function CdTabs({ tabs, active, onChange }) {
  return (
    <div style={{ display: 'flex', gap: 2, padding: '3px', background: 'var(--cd-bg-surface-raised)', borderRadius: 10, width: 'fit-content' }}>
      {tabs.map((t) => (
        <button key={t.value} onClick={() => onChange(t.value)} style={{
          padding: '6px 14px', borderRadius: 8, border: 'none', cursor: 'pointer',
          fontSize: 12, fontWeight: 600,
          background: active === t.value ? 'var(--cd-bg-surface-overlay)' : 'transparent',
          color: active === t.value ? 'var(--cd-text-primary)' : 'var(--cd-text-muted)',
          transition: 'all 150ms',
        }}>{t.label}</button>
      ))}
    </div>
  );
}

/* CdDialog — modal overlay */
export function CdDialog({ open, onClose, title, children, width = 520 }) {
  useEffect(() => {
    if (!open) return;
    function onKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.65)', padding: 20 }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: 'var(--cd-bg-surface)', border: '1px solid var(--cd-border-default)', borderRadius: 14, width: '100%', maxWidth: width, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderBottom: '1px solid var(--cd-border-subtle)' }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)' }}>{title}</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cd-text-muted)', display: 'flex', alignItems: 'center' }}>✕</button>
        </div>
        <div style={{ padding: 18, overflowY: 'auto', flex: 1 }}>{children}</div>
      </div>
    </div>
  );
}

/* CdDataTable — lightweight sortable/paginated table (no external deps) */
export function CdDataTable({ columns, data, onRowClick, pageSize = 20, filter = '', emptyMessage = 'No records found.' }) {
  const [sortKey, setSortKey] = useState('');
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(0);

  function toggleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
    setPage(0);
  }

  const filtered = data.filter((row) => {
    if (!filter) return true;
    return Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(filter.toLowerCase()));
  });

  const sorted = sortKey ? [...filtered].sort((a, b) => {
    const av = a[sortKey] ?? ''; const bv = b[sortKey] ?? '';
    const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
    return sortDir === 'asc' ? cmp : -cmp;
  }) : filtered;

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const paged = sorted.slice(page * pageSize, (page + 1) * pageSize);

  const thStyle = { padding: '10px 14px', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', textAlign: 'left', background: 'var(--cd-bg-surface)', borderBottom: '1px solid var(--cd-border-default)', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' };
  const tdStyle = { padding: '11px 14px', fontSize: 13, color: 'var(--cd-text-primary)', borderBottom: '1px solid var(--cd-border-subtle)', verticalAlign: 'middle' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid var(--cd-border-default)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', background: 'var(--cd-bg-surface)' }}>
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key || col.header} style={thStyle} onClick={() => col.sortable !== false && toggleSort(col.key)}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {col.header}
                    {col.sortable !== false && (
                      sortKey === col.key && sortDir === 'asc' ? <ChevronUp size={12} /> :
                      sortKey === col.key && sortDir === 'desc' ? <ChevronDown size={12} /> :
                      <ChevronsUpDown size={12} style={{ opacity: 0.3 }} />
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 ? (
              <tr><td colSpan={columns.length} style={{ ...tdStyle, textAlign: 'center', color: 'var(--cd-text-muted)', padding: '32px 14px' }}>{emptyMessage}</td></tr>
            ) : paged.map((row, i) => (
              <tr key={row.id ?? i}
                onClick={() => onRowClick?.(row)}
                style={{ cursor: onRowClick ? 'pointer' : 'default', transition: 'background 100ms' }}
                onMouseEnter={(e) => { if (onRowClick) e.currentTarget.style.background = 'var(--cd-bg-surface-raised)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = ''; }}>
                {columns.map((col) => (
                  <td key={col.key || col.header} style={tdStyle}>
                    {col.cell ? col.cell(row) : row[col.key] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pageCount > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 4px', fontSize: 12, color: 'var(--cd-text-muted)' }}>
          <span>{sorted.length} record(s)</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-secondary)', cursor: page > 0 ? 'pointer' : 'not-allowed', opacity: page > 0 ? 1 : 0.4 }}>‹ Prev</button>
            <span style={{ padding: '4px 10px', color: 'var(--cd-text-primary)' }}>{page + 1} / {pageCount}</span>
            <button onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} disabled={page >= pageCount - 1} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', color: 'var(--cd-text-secondary)', cursor: page < pageCount - 1 ? 'pointer' : 'not-allowed', opacity: page < pageCount - 1 ? 1 : 0.4 }}>Next ›</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* CdInput — styled text input */
export function CdInput({ value, onChange, placeholder, type = 'text', style, disabled, autoFocus }) {
  return (
    <input
      type={type} value={value} onChange={onChange} placeholder={placeholder}
      disabled={disabled} autoFocus={autoFocus}
      style={{
        width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 13,
        background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)',
        color: 'var(--cd-text-primary)', outline: 'none', boxSizing: 'border-box',
        fontFamily: 'var(--cd-font-sans)', transition: 'border-color 150ms',
        ...style,
      }}
      onFocus={(e) => { e.target.style.borderColor = 'var(--cd-border-focus)'; }}
      onBlur={(e) => { e.target.style.borderColor = 'var(--cd-border-default)'; }}
    />
  );
}

/* CdTextarea */
export function CdTextarea({ value, onChange, placeholder, rows = 4, style, disabled }) {
  return (
    <textarea
      value={value} onChange={onChange} placeholder={placeholder}
      rows={rows} disabled={disabled}
      style={{
        width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 13,
        background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)',
        color: 'var(--cd-text-primary)', outline: 'none', resize: 'vertical', boxSizing: 'border-box',
        fontFamily: 'var(--cd-font-sans)', ...style,
      }}
      onFocus={(e) => { e.target.style.borderColor = 'var(--cd-border-focus)'; }}
      onBlur={(e) => { e.target.style.borderColor = 'var(--cd-border-default)'; }}
    />
  );
}

/* CdFieldRow — label + input pair */
export function CdFieldRow({ label, required, children, hint }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--cd-text-secondary)' }}>
        {label}{required && <span style={{ color: '#F87171', marginLeft: 2 }}>*</span>}
      </label>
      {children}
      {hint && <div style={{ fontSize: 11, color: 'var(--cd-text-muted)' }}>{hint}</div>}
    </div>
  );
}

/* CdSelect — styled select */
export function CdSelect({ value, onChange, children, style, disabled }) {
  return (
    <select value={value} onChange={onChange} disabled={disabled}
      style={{
        width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 13,
        background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)',
        color: 'var(--cd-text-primary)', outline: 'none', cursor: 'pointer', boxSizing: 'border-box',
        fontFamily: 'var(--cd-font-sans)', ...style,
      }}>
      {children}
    </select>
  );
}

/* CdSectionHeader — page section label */
export function CdSectionHeader({ title, subtitle, right }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 20 }}>
      <div>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: 'var(--cd-text-primary)', margin: 0, fontFamily: 'var(--cd-font-sans)' }}>{title}</h1>
        {subtitle && <p style={{ fontSize: 13, color: 'var(--cd-text-muted)', margin: '4px 0 0' }}>{subtitle}</p>}
      </div>
      {right && <div style={{ flexShrink: 0 }}>{right}</div>}
    </div>
  );
}

/* add spin keyframe once */
if (typeof document !== 'undefined' && !document.getElementById('cd-spin-style')) {
  const s = document.createElement('style');
  s.id = 'cd-spin-style';
  s.textContent = '@keyframes spin { to { transform: rotate(360deg); } }';
  document.head.appendChild(s);
}
