import React from 'react';
import { UserRole, Language, ThemeMode, ScreenId } from '../../types';
import { getT } from '../../i18n';
import { 
  ShieldCheck, 
  Globe, 
  Moon, 
  Sun, 
  UserCircle, 
  AlertTriangle,
  Layers,
  BookOpen
} from 'lucide-react';

interface TopBarProps {
  role: UserRole;
  setRole: (role: UserRole) => void;
  lang: Language;
  setLang: (lang: Language) => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  activeScreen: ScreenId;
  setActiveScreen: (screen: ScreenId) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  role,
  setRole,
  lang,
  setLang,
  theme,
  setTheme,
  activeScreen,
  setActiveScreen,
}) => {
  const t = getT(lang);

  return (
    <header className="h-14 border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-4 flex items-center justify-between shrink-0 select-none z-30 transition-colors">
      {/* Zone 1: Single text element wordmark */}
      <div className="flex items-center gap-3">
        <button 
          onClick={() => setActiveScreen(role === 'COMPLIANCE_ADMIN' ? 'ceco-dashboard' : role === 'SUPER_ADMIN' ? 'super-admin' : 'officer-dashboard')}
          className="flex items-center gap-2 group text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded bg-[var(--cd-accent-primary)]/15 border border-[var(--cd-accent-primary)]/30 flex items-center justify-center text-[var(--cd-accent-primary)] font-bold text-sm">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <span className="text-sm font-bold tracking-tight text-[var(--cd-text-primary)] block leading-tight">
              Control Desk
            </span>
            <span className="text-[10px] text-[var(--cd-text-muted)] block leading-none font-mono">
              v4.2 · BAFA ICP OS
            </span>
          </div>
        </button>

        {/* CECO Criminal Liability Badge indicator if applicable */}
        {role === 'COMPLIANCE_ADMIN' && (
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--cd-status-ceco-bg)] border border-[var(--cd-status-ceco-border)] text-[var(--cd-status-ceco-text)] text-xs font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 animate-pulse" />
            <span>§18/19 AWG Exposure: Active</span>
          </div>
        )}
      </div>

      {/* Zone 2: Navigation Links & Quick Screen Selector */}
      <nav className="hidden md:flex items-center gap-1 lg:gap-2 text-xs font-medium text-[var(--cd-text-secondary)]">
        <button
          onClick={() => setActiveScreen(role === 'COMPLIANCE_ADMIN' ? 'ceco-dashboard' : role === 'SUPER_ADMIN' ? 'super-admin' : 'officer-dashboard')}
          className={`px-2.5 py-1.5 rounded transition-colors ${
            activeScreen === 'officer-dashboard' || activeScreen === 'ceco-dashboard'
              ? 'text-[var(--cd-text-primary)] bg-[var(--cd-bg-surface-raised)] font-semibold'
              : 'hover:text-[var(--cd-text-primary)]'
          }`}
        >
          {t.dashboard}
        </button>

        <button
          onClick={() => setActiveScreen('case-register')}
          className={`px-2.5 py-1.5 rounded transition-colors ${
            activeScreen === 'case-register'
              ? 'text-[var(--cd-text-primary)] bg-[var(--cd-bg-surface-raised)] font-semibold'
              : 'hover:text-[var(--cd-text-primary)]'
          }`}
        >
          {t.complianceRegister}
        </button>

        <button
          onClick={() => setActiveScreen('case-detail')}
          className={`px-2.5 py-1.5 rounded transition-colors ${
            activeScreen === 'case-detail'
              ? 'text-[var(--cd-text-primary)] bg-[var(--cd-bg-surface-raised)] font-semibold'
              : 'hover:text-[var(--cd-text-primary)]'
          }`}
        >
          {lang === 'ar' ? 'تفاصيل الحالة' : 'Case Detail'}
        </button>

        <button
          onClick={() => setActiveScreen('live-monitor')}
          className={`px-2.5 py-1.5 rounded transition-colors flex items-center gap-1.5 ${
            activeScreen === 'live-monitor'
              ? 'text-[var(--cd-status-ai-text)] bg-[var(--cd-status-ai-bg)] font-semibold'
              : 'hover:text-[var(--cd-text-primary)]'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>{lang === 'ar' ? 'المراقب المباشر' : 'Live Monitor'}</span>
        </button>

        <button
          onClick={() => setActiveScreen('bafa-icp')}
          className={`px-2.5 py-1.5 rounded transition-colors ${
            activeScreen === 'bafa-icp'
              ? 'text-[var(--cd-text-primary)] bg-[var(--cd-bg-surface-raised)] font-semibold'
              : 'hover:text-[var(--cd-text-primary)]'
          }`}
        >
          {t.bafaIcpProgramme}
        </button>

        <button
          onClick={() => setActiveScreen('design-system')}
          className={`px-2.5 py-1.5 rounded transition-colors flex items-center gap-1 ${
            activeScreen === 'design-system'
              ? 'text-[var(--cd-accent-primary)] bg-[var(--cd-accent-subtle)] font-bold'
              : 'text-[var(--cd-accent-primary)] hover:underline'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'دليل نظام التصميم' : 'Design System Spec'}</span>
        </button>
      </nav>

      {/* Zone 3: Actions & System Switches */}
      <div className="flex items-center gap-2">
        {/* Role Switcher */}
        <div className="relative flex items-center bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] rounded px-2 py-1 text-xs">
          <UserCircle className="w-3.5 h-3.5 text-[var(--cd-text-muted)] me-1.5 shrink-0" />
          <select
            value={role}
            onChange={(e) => {
              const newRole = e.target.value as UserRole;
              setRole(newRole);
              if (newRole === 'COMPLIANCE_ADMIN') setActiveScreen('ceco-dashboard');
              else if (newRole === 'SUPER_ADMIN') setActiveScreen('super-admin');
              else setActiveScreen('officer-dashboard');
            }}
            className="bg-transparent text-[var(--cd-text-primary)] text-xs font-medium focus:outline-none cursor-pointer"
            aria-label="Select User Role"
          >
            <option value="COMPLIANCE_OFFICER" className="bg-[var(--cd-bg-surface)] text-[var(--cd-text-primary)]">
              Officer
            </option>
            <option value="COMPLIANCE_ADMIN" className="bg-[var(--cd-bg-surface)] text-[var(--cd-text-primary)]">
              CECO (Admin)
            </option>
            <option value="COMPLIANCE_VIEWER" className="bg-[var(--cd-bg-surface)] text-[var(--cd-text-primary)]">
              Viewer
            </option>
            <option value="SUPER_ADMIN" className="bg-[var(--cd-bg-surface)] text-[var(--cd-text-primary)]">
              Super Admin
            </option>
          </select>
        </div>

        {/* Bilingual EN / AR Language Switcher */}
        <button
          onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] hover:border-[var(--cd-border-hover)] text-xs font-semibold text-[var(--cd-text-primary)] transition-colors cursor-pointer"
          title={lang === 'en' ? 'Switch to Arabic (RTL)' : 'تبديل إلى الإنجليزية'}
        >
          <Globe className="w-3.5 h-3.5 text-[var(--cd-accent-primary)]" />
          <span>{lang === 'en' ? 'العربية' : 'English'}</span>
        </button>

        {/* Dark / Light Theme Toggle */}
        <button
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="p-1.5 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] hover:border-[var(--cd-border-hover)] text-[var(--cd-text-secondary)] hover:text-[var(--cd-text-primary)] transition-colors cursor-pointer"
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label="Toggle Theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-600" />}
        </button>

        {/* Primary Case Creation CTA */}
        <button
          onClick={() => setActiveScreen('intake-step1')}
          className="cd-btn cd-btn-primary text-xs py-1 px-3 shadow-sm font-semibold"
        >
          <span>+ {t.createCase}</span>
        </button>
      </div>
    </header>
  );
};
