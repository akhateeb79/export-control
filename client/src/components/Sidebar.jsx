'use strict';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard, FilePlus, FileCheck2, Inbox, AlertOctagon,
  Cpu, ShieldAlert, Sliders, Scale, Building2, Users2,
  FileSpreadsheet, Activity, History, FileText, Lock, Server,
  FolderGit2, Shield, ChevronRight, Bell, Settings, BarChart2,
  BookOpen, CalendarDays, Key, LogOut, Globe, Monitor, Layers
} from 'lucide-react';

function NavItem({ to, icon: Icon, label, badge, badgeType = 'neutral', exact, collapsed, title }) {
  const location = useLocation();
  const isActive = exact
    ? location.pathname === to
    : (to === '/' ? location.pathname === '/' : location.pathname.startsWith(to));

  const badgeColor = {
    ceco:    { background: 'var(--cd-status-ceco-bg)', color: 'var(--cd-status-ceco-text)', border: '1px solid var(--cd-status-ceco-border)' },
    blocked: { background: 'var(--cd-status-blocked-bg)', color: 'var(--cd-status-blocked-text)' },
    pending: { background: 'var(--cd-status-pending-bg)', color: 'var(--cd-status-pending-text)' },
    neutral: { background: 'var(--cd-bg-surface-overlay)', color: 'var(--cd-text-secondary)' },
  }[badgeType] || {};

  return (
    <NavLink
      to={to}
      title={collapsed ? (title || label) : undefined}
      style={{ textDecoration: 'none' }}
      className={`nav-link${isActive ? ' active' : ''}`}
    >
      {Icon && <Icon size={16} style={{ flexShrink: 0, opacity: isActive ? 1 : 0.7 }} />}
      {!collapsed && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>}
      {!collapsed && badge != null && (
        <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, ...badgeColor }}>
          {badge}
        </span>
      )}
    </NavLink>
  );
}

function Section({ label, children, collapsed }) {
  return (
    <div className="nav-section">
      {label && !collapsed && (
        <div className="nav-section-label" style={{ fontFamily: 'var(--cd-font-sans)' }}>{label}</div>
      )}
      {children}
    </div>
  );
}

export default function Sidebar({ role, user, cecoCount = 0, onSignOut }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const [collapsed, setCollapsed] = useState(false);

  const isPlatformAdmin = role === 'SUPER_ADMIN' && !user?.tenant_id;
  const isAdmin   = role === 'COMPLIANCE_ADMIN';
  const isOfficer = role === 'COMPLIANCE_OFFICER';
  const isViewer  = role === 'COMPLIANCE_VIEWER';
  const canCreate = !isPlatformAdmin && !isViewer;

  const displayName = user?.display_name || user?.full_name || user?.email?.split('@')[0] || 'User';
  const initials = displayName.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'U';

  const roleLabel = isPlatformAdmin ? (lang === 'ar' ? 'مدير المنصة' : 'Platform Admin')
    : isAdmin ? (lang === 'ar' ? 'مسؤول CECO التنفيذي' : 'CECO / Compliance Admin')
    : isOfficer ? (lang === 'ar' ? 'مسؤول الامتثال' : 'Compliance Officer')
    : (lang === 'ar' ? 'مراقب تنفيذي' : 'Executive Viewer');

  return (
    <aside
      className={`sidebar${collapsed ? ' sidebar-collapsed' : ''}`}
      style={{ width: collapsed ? 64 : 240, transition: 'width 0.2s ease' }}
    >
      {/* Brand */}
      <div className="sidebar-brand">
        <div className="sidebar-brand-icon" style={{ background: 'var(--cd-accent-subtle)', border: '1px solid var(--cd-accent-ring)', color: 'var(--cd-accent-primary)' }}>
          <Shield size={16} />
        </div>
        {!collapsed && (
          <div>
            <div className="sidebar-brand-name" style={{ fontFamily: 'var(--cd-font-sans)' }}>Control Desk</div>
            <div className="sidebar-brand-sub" style={{ fontFamily: 'var(--cd-font-mono)' }}>v4.2 · BAFA ICP OS</div>
          </div>
        )}
      </div>

      {/* Current Perspective role banner */}
      <div style={{
        padding: collapsed ? '8px' : '8px 12px',
        borderBottom: '1px solid var(--cd-border-subtle)',
        display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between',
        minHeight: 40,
      }}>
        {!collapsed && (
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--cd-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--cd-font-mono)' }}>
              {lang === 'ar' ? 'الدور النشط' : 'Current Perspective'}
            </div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cd-text-primary)', marginTop: 1, fontFamily: 'var(--cd-font-sans)' }}>
              {roleLabel}
            </div>
          </div>
        )}
        <button
          className="nav-collapse-btn"
          onClick={() => setCollapsed(c => !c)}
          title={collapsed ? (lang === 'ar' ? 'توسيع' : 'Expand') : (lang === 'ar' ? 'طي' : 'Collapse')}
          style={{ flexShrink: 0 }}
        >
          <ChevronRight
            size={15}
            style={{
              transform: collapsed ? 'rotate(0deg)' : 'rotate(180deg)',
              transition: 'transform 0.2s',
              color: 'var(--cd-text-muted)',
            }}
          />
        </button>
      </div>

      {/* CECO liability indicator */}
      {isAdmin && !collapsed && (cecoCount > 0) && (
        <div style={{ margin: '8px 10px 0', padding: '6px 10px', borderRadius: 6, background: 'var(--cd-status-ceco-bg)', border: '1px solid var(--cd-status-ceco-border)', color: 'var(--cd-status-ceco-text)', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
          <AlertOctagon size={13} />
          <span>{lang === 'ar' ? `${cecoCount} قرارات تتطلب توقيعك` : `${cecoCount} cases need sign-off`}</span>
        </div>
      )}

      {/* Navigation */}
      <nav style={{ flex: 1, overflowY: 'auto' }}>
        {isPlatformAdmin ? (
          <>
            <Section label={lang === 'ar' ? 'عمليات المنصة' : 'Platform Operations'} collapsed={collapsed}>
              <NavItem to="/admin/dashboard/overview" icon={Monitor}    label={lang === 'ar' ? 'نظرة عامة على المؤسسات' : 'Multi-Tenant Overview'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/monitor"  icon={Activity}   label={lang === 'ar' ? 'منسق الوكلاء المركزي' : '9-Agent Orchestrator'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/lists"    icon={Shield}     label={lang === 'ar' ? 'مزامنة قوائم الحظر' : 'Watchlist Synchronization'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/system"   icon={Lock}       label={lang === 'ar' ? 'إدارة مفاتيح الأمان' : 'KMS & Hardware Security'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'المؤسسات' : 'Tenants'} collapsed={collapsed}>
              <NavItem to="/admin/dashboard/tenants"  icon={Building2}  label={lang === 'ar' ? 'المؤسسات' : 'Tenants'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/users"    icon={Users2}     label={lang === 'ar' ? 'المستخدمون والوصول' : 'Users & Access'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'محرك الامتثال' : 'Compliance Engine'} collapsed={collapsed}>
              <NavItem to="/admin/dashboard/cases"    icon={FileCheck2} label={lang === 'ar' ? 'الإشراف على الحالات' : 'Case Oversight'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/agents"   icon={Cpu}        label={lang === 'ar' ? 'إعداد الوكلاء التسعة' : '9-Agent Configuration'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/sanctions" icon={ShieldAlert} label={lang === 'ar' ? 'مصادر القوائم' : 'Watchlist Sources'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/rules"    icon={FileText}   label={lang === 'ar' ? 'قواعد الامتثال' : 'Compliance Rules'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/licence"  icon={Key}        label={lang === 'ar' ? 'استثناءات الترخيص' : 'Licence Exceptions'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'البيانات المرجعية' : 'Reference Data'} collapsed={collapsed}>
              <NavItem to="/admin/dashboard/product-eccn" icon={Layers}  label={lang === 'ar' ? 'كتالوج ECCN' : 'Product & ECCN Catalog'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/uae-list"     icon={Shield}  label={lang === 'ar' ? 'قائمة الإمارات' : 'UAE Control List'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'الحوكمة' : 'Governance'} collapsed={collapsed}>
              <NavItem to="/admin/dashboard/audit"         icon={FolderGit2} label={lang === 'ar' ? 'التدقيق والتقارير' : 'Audit & Reports'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/intelligence"  icon={Sliders}    label={lang === 'ar' ? 'تقرير الاستخبارات' : 'Intelligence Report'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/notifications" icon={Bell}       label={lang === 'ar' ? 'الإشعارات' : 'Notifications'} collapsed={collapsed} />
              <NavItem to="/admin/dashboard/data"          icon={BookOpen}   label={lang === 'ar' ? 'إدارة البيانات' : 'Data Management'} collapsed={collapsed} />
            </Section>
          </>
        ) : isAdmin ? (
          <>
            <Section label={lang === 'ar' ? 'الرقابة التنفيذية' : 'Executive Oversight'} collapsed={collapsed}>
              <NavItem to="/" exact icon={LayoutDashboard}  label={lang === 'ar' ? 'مقصورة قيادة CECO' : 'CECO Oversight Cockpit'} badge={cecoCount > 0 ? cecoCount : null} badgeType="ceco" collapsed={collapsed} />
              <NavItem to="/cases/ceco-review" icon={AlertOctagon} label={lang === 'ar' ? 'توقيعات المسؤولية الشخصية' : 'Personal Liability Sign-Off'} badge={cecoCount > 0 ? cecoCount : null} badgeType="ceco" collapsed={collapsed} />
              <NavItem to="/cases/registry"    icon={FolderGit2}   label={lang === 'ar' ? 'السجل العام للحالات' : 'Master Case Register'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'حوكمة BAFA ICP' : 'BAFA ICP Governance'} collapsed={collapsed}>
              <NavItem to="/icp"              icon={Scale}         label={lang === 'ar' ? 'مصفوفة معايير BAFA التسعة' : 'BAFA 9-Criteria Matrix'} collapsed={collapsed} />
              <NavItem to="/icp/setup"        icon={Settings}      label={lang === 'ar' ? 'ملف التدقيق الألماني' : 'German Regulator Dossier'} collapsed={collapsed} />
              <NavItem to="/icp/audit"        icon={FileSpreadsheet} label={lang === 'ar' ? 'التدقيق والإجراءات' : 'Audits & Actions'} collapsed={collapsed} />
              <NavItem to="/icp/licences"     icon={Key}           label={lang === 'ar' ? 'تراخيص التصدير' : 'Export Licences'} collapsed={collapsed} />
              <NavItem to="/icp/itt-policy"   icon={FileText}      label={lang === 'ar' ? 'دليل الامتثال المؤسسي' : 'Corporate ICP Manual'} collapsed={collapsed} />
              <NavItem to="/icp/self-disclosures" icon={History}   label={lang === 'ar' ? 'الإفصاح الذاتي الطوعي' : 'Voluntary Self-Disclosure'} collapsed={collapsed} />
              <NavItem to="/icp/audit-readiness"  icon={Shield}    label={lang === 'ar' ? 'جاهزية التدقيق' : 'Audit Readiness'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'الاستخبارات والإفصاحات' : 'Intelligence & Filings'} collapsed={collapsed}>
              <NavItem to="/intelligence" icon={Activity}  label={lang === 'ar' ? 'موجز تنفيذ الوكلاء التسعة' : '9-Agent Execution Feed'} collapsed={collapsed} />
              <NavItem to="/reports"      icon={BarChart2} label={lang === 'ar' ? 'تقارير مجلس الإدارة' : 'Statutory Board Briefs'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'الحساب' : 'Account'} collapsed={collapsed}>
              <NavItem to="/admin/organisation" icon={Building2} label={lang === 'ar' ? 'المؤسسة' : 'Organisation'} collapsed={collapsed} />
              <NavItem to="/settings"           icon={Settings}  label={lang === 'ar' ? 'الإعدادات' : 'Settings'} collapsed={collapsed} />
            </Section>
          </>
        ) : isOfficer ? (
          <>
            <Section label={lang === 'ar' ? 'قائمة العمل اليومية' : 'Daily Queue'} collapsed={collapsed}>
              <NavItem to="/"              exact icon={LayoutDashboard} label={lang === 'ar' ? 'لوحة التحكم اليومية' : 'Officer Dashboard'} collapsed={collapsed} />
              <NavItem to="/cases/registry"     icon={FileCheck2}       label={lang === 'ar' ? 'الشحنات النشطة' : 'Active Shipments'} collapsed={collapsed} />
              <NavItem to="/cases/registry?state=BLOCKED" icon={ShieldAlert} label={lang === 'ar' ? 'مراجعة قوائم العقوبات' : 'Sanctions Review'} badgeType="blocked" collapsed={collapsed} />
              <NavItem to="/cases/new"          icon={FilePlus}         label={lang === 'ar' ? 'معالج إنشاء حالة' : 'Case Intake Wizard'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'الفحص والذكاء الاصطناعي' : 'Screening & AI'} collapsed={collapsed}>
              <NavItem to="/recommended-actions" icon={Activity}  label={lang === 'ar' ? 'المراقب المباشر للوكلاء' : 'Live Agent Monitor'} collapsed={collapsed} />
              <NavItem to="/parties"             icon={Users2}    label={lang === 'ar' ? 'قاعدة الكيانات المحظورة' : 'Denied Parties DB'} collapsed={collapsed} />
              <NavItem to="/icp"                 icon={Scale}     label={lang === 'ar' ? 'المصنف الفني المزدوج' : 'Dual-Use Classifier'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'السجلات والتدقيق' : 'Records & Audit'} collapsed={collapsed}>
              <NavItem to="/cases/registry" icon={FolderGit2}  label={lang === 'ar' ? 'سجل الامتثال' : 'Compliance Register'} collapsed={collapsed} />
              <NavItem to="/documents"      icon={FileText}    label={lang === 'ar' ? 'خزانة المستندات القانونية' : 'Document Vault (WORM)'} collapsed={collapsed} />
              <NavItem to="/reports"        icon={History}     label={lang === 'ar' ? 'سجل التدقيق المشفر' : 'Immutable Audit Log'} collapsed={collapsed} />
            </Section>
            <Section label={lang === 'ar' ? 'الحساب' : 'Account'} collapsed={collapsed}>
              <NavItem to="/settings" icon={Settings} label={lang === 'ar' ? 'الإعدادات' : 'Settings'} collapsed={collapsed} />
            </Section>
          </>
        ) : isViewer ? (
          <>
            <Section label={lang === 'ar' ? 'الرصد والقراءة التنفيذية' : 'Monitoring & Readout'} collapsed={collapsed}>
              <NavItem to="/"               exact icon={LayoutDashboard} label={lang === 'ar' ? 'الملخص التنفيذي' : 'Executive Summary'} collapsed={collapsed} />
              <NavItem to="/cases/registry"       icon={FolderGit2}      label={lang === 'ar' ? 'سجل الحالات للقراءة فقط' : 'ReadOnly Register'} collapsed={collapsed} />
              <NavItem to="/icp"                  icon={Scale}           label={lang === 'ar' ? 'بطاقة أداء ICP' : 'ICP Scorecard'} collapsed={collapsed} />
              <NavItem to="/reports"              icon={BarChart2}       label={lang === 'ar' ? 'رصد أداء النظام' : 'System Telemetry'} collapsed={collapsed} />
            </Section>
            <Section collapsed={collapsed}>
              <NavItem to="/settings" icon={Settings} label={lang === 'ar' ? 'الإعدادات' : 'Settings'} collapsed={collapsed} />
            </Section>
          </>
        ) : null}
      </nav>

      {/* Footer: BAFA regulatory seal */}
      <div className="sidebar-footer">
        {!collapsed ? (
          <div style={{ marginBottom: 8, fontFamily: 'var(--cd-font-mono)', color: 'var(--cd-text-muted)', fontSize: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
              <span>BAFA ICP Standard</span>
              <span style={{ color: '#34D399', fontWeight: 700 }}>VERIFIED</span>
            </div>
            <div style={{ marginBottom: 2 }}>WORM Ledger: SHA-256 #8819</div>
            <div style={{ fontSize: 9, color: 'var(--cd-text-disabled)' }}>German Foreign Trade Act §8 AWV</div>
          </div>
        ) : null}
        <div
          className="sidebar-user"
          onClick={onSignOut}
          title={lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}
        >
          <div className="sidebar-avatar cd-avatar" style={{ fontFamily: 'var(--cd-font-sans)' }}>{initials}</div>
          {!collapsed && (
            <>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="sidebar-user-name">{displayName}</div>
                <div className="sidebar-user-role">{roleLabel}</div>
              </div>
              <LogOut size={13} style={{ color: 'var(--cd-text-muted)', flexShrink: 0 }} />
            </>
          )}
          {collapsed && (
            <div style={{ position: 'absolute', bottom: 10, display: 'flex', justifyContent: 'center', width: '100%' }}>
              <Shield size={14} style={{ color: '#34D399' }} />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
