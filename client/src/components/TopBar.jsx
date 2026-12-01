import { useState, useRef, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api';
import { Link, useLocation } from 'react-router-dom';
import {
  Search, Bell, Sun, Moon, Globe, ChevronDown, LogOut,
  ShieldCheck, AlertTriangle, Settings, FilePlus
} from 'lucide-react';

function useClickOutside(ref, handler) {
  useEffect(() => {
    const listener = (e) => { if (ref.current && !ref.current.contains(e.target)) handler(); };
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, [ref, handler]);
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => localStorage.getItem('cd-theme') || 'dark');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : '');
    localStorage.setItem('cd-theme', theme);
  }, [theme]);
  const isDark = theme === 'dark';
  return (
    <button
      className="topbar-btn"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {isDark
        ? <Sun size={15} style={{ color: '#FBBF24' }} />
        : <Moon size={15} style={{ color: '#3B82F6' }} />
      }
    </button>
  );
}

function LangToggle() {
  const { i18n } = useTranslation();
  const isAr = i18n.language?.startsWith('ar');
  function toggle() {
    const next = isAr ? 'en' : 'ar';
    i18n.changeLanguage(next);
    document.documentElement.dir  = next === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = next;
    localStorage.setItem('cd-lang', next);
  }
  return (
    <button className="lang-toggle" onClick={toggle} title={isAr ? 'Switch to English' : 'تبديل إلى العربية'}>
      <Globe size={13} style={{ color: 'var(--cd-accent-primary)' }} />
      <span>{isAr ? 'English' : 'العربية'}</span>
    </button>
  );
}

function NotificationBell() {
  const [open, setOpen]     = useState(false);
  const [notes, setNotes]   = useState([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false));

  useEffect(() => {
    apiFetch('/api/v1/notifications?unread_only=true&limit=6')
      .then(d => { setNotes(d.findings || []); setUnread(d.total_unread || 0); })
      .catch(() => {});
  }, []);

  const markAll = () => {
    apiFetch('/api/v1/notifications/read-all', { method: 'POST' }).catch(() => {});
    setUnread(0);
    setNotes(n => n.map(x => ({ ...x, is_read: true })));
  };

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="topbar-btn" onClick={() => setOpen(o => !o)} title="Notifications" style={{ position: 'relative' }}>
        <Bell size={15} />
        {unread > 0 && <span className="topbar-notif-badge" style={{ background: 'var(--cd-status-blocked-text)' }} />}
      </button>
      {open && (
        <div className="notif-panel" style={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0, left: 'auto' }}>
          <div className="notif-header">
            <span style={{ fontFamily: 'var(--cd-font-sans)', fontWeight: 600, fontSize: 13, color: 'var(--cd-text-primary)' }}>Notifications</span>
            {unread > 0 && (
              <button className="cd-btn cd-btn-ghost" style={{ fontSize: 11, padding: '2px 8px' }} onClick={markAll}>
                Mark all read
              </button>
            )}
          </div>
          <div className="notif-list">
            {notes.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--cd-text-muted)', fontSize: 13 }}>
                No new notifications
              </div>
            ) : notes.map(n => (
              <div key={n.id} className={`notif-item${n.is_read ? '' : ' unread'}`}>
                <div style={{ fontWeight: 500, color: 'var(--cd-text-primary)', fontSize: 13, marginBottom: 2 }}>{n.title || n.type}</div>
                <div style={{ color: 'var(--cd-text-secondary)', fontSize: 12 }}>{n.message || n.body}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu({ user, onSignOut }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false));
  const { i18n } = useTranslation();
  const isAr = i18n.language?.startsWith('ar');

  const displayName = user?.display_name || user?.full_name || user?.email?.split('@')[0] || 'User';
  const initials = displayName.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'U';
  const roleLabel = user?.role === 'COMPLIANCE_ADMIN' ? (isAr ? 'CECO' : 'CECO / Admin')
    : user?.role === 'COMPLIANCE_OFFICER' ? (isAr ? 'مسؤول الامتثال' : 'Compliance Officer')
    : user?.role === 'SUPER_ADMIN' ? (isAr ? 'مدير المنصة' : 'Super Admin')
    : (isAr ? 'مراقب تنفيذي' : 'Viewer');

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px',
          borderRadius: 6, border: '1px solid var(--cd-border-default)',
          background: 'var(--cd-bg-surface-raised)', cursor: 'pointer',
          color: 'var(--cd-text-primary)',
        }}
      >
        <div className="cd-avatar" style={{ width: 26, height: 26, fontSize: 11 }}>{initials}</div>
        {user?.role === 'COMPLIANCE_ADMIN' && (
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--cd-status-ceco-text)', flexShrink: 0 }} className="cd-pulse" />
        )}
        <ChevronDown size={12} style={{ color: 'var(--cd-text-muted)' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0, left: 'auto',
          minWidth: 200, background: 'var(--cd-bg-surface-raised)',
          border: '1px solid var(--cd-border-default)', borderRadius: 8,
          boxShadow: 'var(--cd-shadow-lg)', zIndex: 100, overflow: 'hidden',
        }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--cd-border-subtle)' }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--cd-text-primary)' }}>{displayName}</div>
            <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 2 }}>{roleLabel}</div>
            {user?.email && <div style={{ fontSize: 11, color: 'var(--cd-text-muted)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</div>}
          </div>
          <Link
            to="/settings"
            onClick={() => setOpen(false)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', fontSize: 13, color: 'var(--cd-text-secondary)', textDecoration: 'none' }}
            className="topbar-btn"
          >
            <Settings size={13} /> Settings
          </Link>
          <button
            onClick={() => { setOpen(false); onSignOut?.(); }}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', fontSize: 13, width: '100%', border: 'none', background: 'none', cursor: 'pointer', color: 'var(--cd-status-blocked-text)', fontFamily: 'inherit' }}
          >
            <LogOut size={13} /> {isAr ? 'تسجيل الخروج' : 'Sign Out'}
          </button>
        </div>
      )}
    </div>
  );
}

/* Center nav link — active = surface-raised bg */
function CenterNavLink({ to, children, exact, ping }) {
  const location = useLocation();
  const isActive = exact
    ? location.pathname === to
    : location.pathname.startsWith(to);
  return (
    <Link
      to={to}
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '5px 10px', borderRadius: 6, fontSize: 12, fontWeight: isActive ? 600 : 500,
        color: isActive ? 'var(--cd-text-primary)' : 'var(--cd-text-secondary)',
        background: isActive ? 'var(--cd-bg-surface-raised)' : 'transparent',
        textDecoration: 'none', whiteSpace: 'nowrap', transition: 'color 0.15s, background 0.15s',
      }}
      onMouseEnter={e => { if (!isActive) e.currentTarget.style.color = 'var(--cd-text-primary)'; }}
      onMouseLeave={e => { if (!isActive) e.currentTarget.style.color = 'var(--cd-text-secondary)'; }}
    >
      {ping && (
        <span style={{ position: 'relative', display: 'inline-flex', width: 8, height: 8 }}>
          <span style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: '#34D399', animation: 'ping 1.5s cubic-bezier(0,0,0.2,1) infinite', opacity: 0.75 }} />
          <span style={{ position: 'relative', width: 8, height: 8, borderRadius: '50%', background: '#34D399', display: 'block' }} />
        </span>
      )}
      {children}
    </Link>
  );
}

export default function TopBar({ user, onSignOut }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language?.startsWith('ar');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);
  const searchOverlayRef = useRef(null);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    setTimeout(() => searchRef.current?.focus(), 50);
  }, []);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); openSearch(); }
      if (e.key === 'Escape') setSearchOpen(false);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [openSearch]);

  useClickOutside(searchOverlayRef, () => setSearchOpen(false));

  const role = user?.role;
  const isCECO       = role === 'COMPLIANCE_ADMIN';
  const isOfficer    = role === 'COMPLIANCE_OFFICER';
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const canCreate    = isCECO || isOfficer;
  const showCenterNav = isOfficer || isCECO;

  return (
    <>
      <header className="top-bar">
        {/* Zone 1: Wordmark + context badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <Link
            to={isSuperAdmin ? '/admin/dashboard/overview' : '/'}
            style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none' }}
          >
            <div style={{
              width: 30, height: 30, borderRadius: 7,
              background: 'var(--cd-accent-subtle)', border: '1px solid var(--cd-accent-ring)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'var(--cd-accent-primary)', flexShrink: 0,
            }}>
              <ShieldCheck size={15} />
            </div>
            <div style={{ lineHeight: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-sans)', letterSpacing: '-0.02em' }}>
                Control Desk
              </div>
              <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', marginTop: 1 }}>
                v4.2 · BAFA ICP OS
              </div>
            </div>
          </Link>

          {isCECO && (
            <div className="ceco-liability-banner" style={{ flexShrink: 0 }}>
              <AlertTriangle size={12} className="cd-pulse" />
              <span>{isAr ? '§18/19 AWG نشط' : '⚠ §18/19 AWG Exposure: Active'}</span>
            </div>
          )}
          {isSuperAdmin && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 6,
              background: 'var(--cd-accent-subtle)', border: '1px solid var(--cd-accent-ring)',
              color: 'var(--cd-accent-primary)', fontSize: 11, fontWeight: 700, flexShrink: 0,
            }}>
              <ShieldCheck size={12} />
              <span>{isAr ? 'عمليات المنصة — OPERATOR ROOT' : 'Platform Operations · OPERATOR ROOT'}</span>
            </div>
          )}
        </div>

        {/* Zone 2: Center nav links (officer + CECO) */}
        {showCenterNav && (
          <nav style={{ display: 'flex', alignItems: 'center', gap: 2, flex: 1, justifyContent: 'center' }}>
            <CenterNavLink to="/" exact>
              {isAr ? 'لوحة التحكم' : 'Dashboard'}
            </CenterNavLink>
            <CenterNavLink to="/cases/registry">
              {isAr ? 'سجل الامتثال' : 'Compliance Register'}
            </CenterNavLink>
            <CenterNavLink to="/recommended-actions" ping>
              {isAr ? 'المراقب المباشر' : 'Live Monitor'}
            </CenterNavLink>
            <CenterNavLink to="/icp">
              {isAr ? 'برنامج BAFA ICP' : 'BAFA ICP Programme'}
            </CenterNavLink>
          </nav>
        )}

        {/* Zone 3: Right actions */}
        <div className="topbar-actions">
          {/* Search icon (Ctrl+K) */}
          <button
            className="topbar-btn"
            onClick={openSearch}
            title={isAr ? 'بحث (Ctrl+K)' : 'Search (Ctrl+K)'}
            style={{ position: 'relative' }}
          >
            <Search size={15} />
            <span style={{ fontSize: 10, color: 'var(--cd-text-disabled)', marginLeft: 4, fontFamily: 'var(--cd-font-mono)', display: window.innerWidth > 1100 ? 'inline' : 'none' }}>
              ⌘K
            </span>
          </button>

          {(isCECO || isOfficer) && <NotificationBell />}
          <ThemeToggle />
          <LangToggle />

          {canCreate && (
            <Link
              to="/cases/new"
              style={{
                display: 'flex', alignItems: 'center', gap: 5, padding: '5px 12px',
                borderRadius: 6, background: 'var(--cd-accent-primary)', color: '#fff',
                fontSize: 12, fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap',
              }}
            >
              <FilePlus size={13} />
              {isAr ? 'حالة جديدة' : '+ Create Case'}
            </Link>
          )}
          {user && <UserMenu user={user} onSignOut={onSignOut} />}
        </div>
      </header>

      {/* Search overlay */}
      {searchOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 200,
          background: 'rgba(7,11,23,0.75)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 80,
        }}>
          <div
            ref={searchOverlayRef}
            style={{
              width: '100%', maxWidth: 520, background: 'var(--cd-bg-surface-raised)',
              border: '1px solid var(--cd-border-default)', borderRadius: 12,
              boxShadow: 'var(--cd-shadow-lg)', overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--cd-border-subtle)' }}>
              <Search size={16} style={{ color: 'var(--cd-text-muted)', flexShrink: 0 }} />
              <input
                ref={searchRef}
                type="search"
                placeholder={isAr ? 'ابحث عن حالة أو طرف أو مرجع…' : 'Search cases, parties, references…'}
                style={{
                  flex: 1, background: 'none', border: 'none', outline: 'none',
                  fontSize: 14, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-sans)',
                }}
                onKeyDown={e => e.key === 'Escape' && setSearchOpen(false)}
              />
              <kbd style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--cd-bg-surface-overlay)', color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>ESC</kbd>
            </div>
            <div style={{ padding: '8px 16px 12px', color: 'var(--cd-text-muted)', fontSize: 12 }}>
              {isAr ? 'اكتب للبحث في الحالات وأسماء الأطراف ومراجع القضايا' : 'Type to search cases, party names, and case references'}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
