import React from 'react';
import { UserRole, Language, ScreenId } from '../../types';
import { getT } from '../../i18n';
import {
  LayoutDashboard,
  FileCheck2,
  AlertOctagon,
  Cpu,
  ShieldAlert,
  Sliders,
  Scale,
  Building2,
  Users2,
  FileSpreadsheet,
  Activity,
  History,
  FileText,
  Lock,
  Server,
  FolderGit2,
  Shield,
  Layers,
  ChevronRight
} from 'lucide-react';

interface SidebarProps {
  role: UserRole;
  lang: Language;
  activeScreen: ScreenId;
  setActiveScreen: (screen: ScreenId) => void;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}

interface NavItem {
  id: string;
  screenId?: ScreenId;
  labelEn: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeCount?: number;
  badgeType?: 'ceco' | 'blocked' | 'pending' | 'neutral';
}

interface NavGroup {
  groupEn: string;
  groupAr: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  role,
  lang,
  activeScreen,
  setActiveScreen,
  collapsed,
  setCollapsed,
}) => {
  const t = getT(lang);

  // Grouped Navigation per role (Maximum 6 groups, maximum 5 items per group)
  const getNavGroups = (): NavGroup[] => {
    switch (role) {
      case 'COMPLIANCE_OFFICER':
        return [
          {
            groupEn: 'Daily Queue',
            groupAr: 'قائمة العمل اليومية',
            items: [
              { id: 'officer-dash', screenId: 'officer-dashboard', labelEn: 'Officer Dashboard', labelAr: 'لوحة التحكم اليومية', icon: LayoutDashboard },
              { id: 'cases-queue', screenId: 'case-register', labelEn: 'Active Shipments', labelAr: 'الشحنات النشطة', icon: FileCheck2, badgeCount: 14, badgeType: 'neutral' },
              { id: 'urgent-hits', screenId: 'case-detail', labelEn: 'Sanctions Review', labelAr: 'مراجعة قوائم العقوبات', icon: ShieldAlert, badgeCount: 2, badgeType: 'blocked' },
              { id: 'new-intake', screenId: 'intake-step1', labelEn: 'Case Intake Wizard', labelAr: 'معالج إنشاء حالة', icon: FileSpreadsheet },
            ],
          },
          {
            groupEn: 'Screening & AI',
            groupAr: 'الفحص والذكاء الاصطناعي',
            items: [
              { id: 'live-monitor', screenId: 'live-monitor', labelEn: 'Live Agent Monitor', labelAr: 'المراقب المباشر للوكلاء', icon: Activity, badgeCount: 9, badgeType: 'pending' },
              { id: 'parties-db', screenId: 'case-register', labelEn: 'Denied Parties DB', labelAr: 'قاعدة الكيانات المحظورة', icon: Users2 },
              { id: 'eccn-classifier', screenId: 'intake-step2', labelEn: 'Dual-Use Classifier', labelAr: 'المصنف الفني المزدوج', icon: Cpu },
            ],
          },
          {
            groupEn: 'Records & Audit',
            groupAr: 'السجلات والتدقيق',
            items: [
              { id: 'case-register', screenId: 'case-register', labelEn: 'Compliance Register', labelAr: 'سجل الامتثال', icon: FolderGit2 },
              { id: 'doc-library', screenId: 'intake-step1', labelEn: 'Document Vault (WORM)', labelAr: 'خزانة المستندات القانونية', icon: FileText },
              { id: 'audit-log', screenId: 'live-monitor', labelEn: 'Immutable Audit Log', labelAr: 'سجل التدقيق المشفر', icon: History },
            ],
          },
        ];

      case 'COMPLIANCE_ADMIN': // CECO
        return [
          {
            groupEn: 'Executive Oversight',
            groupAr: 'الرقابة التنفيذية',
            items: [
              { id: 'ceco-dash', screenId: 'ceco-dashboard', labelEn: 'CECO Oversight Cockpit', labelAr: 'مقصورة قيادة CECO', icon: Shield, badgeCount: 3, badgeType: 'ceco' },
              { id: 'liability-queue', screenId: 'case-detail', labelEn: 'Personal Liability Sign-Off', labelAr: 'توقيعات المسؤولية الشخصية', icon: AlertOctagon, badgeCount: 3, badgeType: 'ceco' },
              { id: 'case-register', screenId: 'case-register', labelEn: 'Master Case Register', labelAr: 'السجل العام للحالات', icon: FolderGit2 },
            ],
          },
          {
            groupEn: 'BAFA ICP Governance',
            groupAr: 'حوكمة برنامج BAFA ICP',
            items: [
              { id: 'bafa-icp', screenId: 'bafa-icp', labelEn: 'BAFA 9-Criteria Matrix', labelAr: 'مصفوفة معايير BAFA التسعة', icon: Scale, badgeCount: 88, badgeType: 'neutral' },
              { id: 'audit-readiness', screenId: 'bafa-icp', labelEn: 'German Regulator Dossier', labelAr: 'ملف التدقيق الألماني', icon: FileSpreadsheet },
              { id: 'policy-framework', screenId: 'bafa-icp', labelEn: 'Corporate ICP Manual', labelAr: 'دليل الامتثال المؤسسي', icon: Lock },
            ],
          },
          {
            groupEn: 'Intelligence & Filings',
            groupAr: 'الاستخبارات والإفصاحات',
            items: [
              { id: 'agent-telemetry', screenId: 'live-monitor', labelEn: '9-Agent Execution Feed', labelAr: 'موجز تنفيذ الوكلاء التسعة', icon: Activity },
              { id: 'voluntary-disclosure', screenId: 'case-register', labelEn: 'Voluntary Self-Disclosure', labelAr: 'الإفصاح الذاتي الطوعي', icon: FileText },
              { id: 'board-reports', screenId: 'bafa-icp', labelEn: 'Statutory Board Briefs', labelAr: 'تقارير مجلس الإدارة النظامية', icon: Building2 },
            ],
          },
        ];

      case 'COMPLIANCE_VIEWER':
        return [
          {
            groupEn: 'Monitoring & Readout',
            groupAr: 'الرصد والقراءة التنفيذية',
            items: [
              { id: 'viewer-dash', screenId: 'officer-dashboard', labelEn: 'Executive Summary', labelAr: 'الملخص التنفيذي', icon: LayoutDashboard },
              { id: 'viewer-reg', screenId: 'case-register', labelEn: 'ReadOnly Register', labelAr: 'سجل الحالات للقراءة فقط', icon: FolderGit2 },
              { id: 'viewer-icp', screenId: 'bafa-icp', labelEn: 'ICP Scorecard', labelAr: 'بطاقة أداء ICP', icon: Scale },
              { id: 'viewer-mon', screenId: 'live-monitor', labelEn: 'System Telemetry', labelAr: 'رصد أداء النظام', icon: Activity },
            ],
          },
        ];

      case 'SUPER_ADMIN':
        return [
          {
            groupEn: 'Platform Operations',
            groupAr: 'عمليات المنصة',
            items: [
              { id: 'super-overview', screenId: 'super-admin', labelEn: 'Multi-Tenant Overview', labelAr: 'نظرة عامة على المؤسسات', icon: Server },
              { id: 'agent-config', screenId: 'live-monitor', labelEn: '9-Agent Core Orchestrator', labelAr: 'منسق الوكلاء المركزي', icon: Cpu },
              { id: 'watchlist-sync', screenId: 'super-admin', labelEn: 'Watchlist Synchronization', labelAr: 'مزامنة قوائم الحظر العالمية', icon: Activity },
              { id: 'tenant-keys', screenId: 'super-admin', labelEn: 'KMS & Hardware Security', labelAr: 'إدارة مفاتيح الأمان المؤسسية', icon: Lock },
            ],
          },
        ];
    }
  };

  const navGroups = getNavGroups();

  return (
    <aside
      className={`h-[calc(100vh-3.5rem)] border-e border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] flex flex-col shrink-0 transition-all duration-200 select-none ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      {/* Role Banner / Context */}
      <div className="p-3 border-b border-[var(--cd-border-subtle)] flex items-center justify-between">
        {!collapsed && (
          <div>
            <div className="text-[11px] font-semibold text-[var(--cd-text-muted)] uppercase tracking-wider">
              {lang === 'ar' ? 'الدور النشط' : 'Current Perspective'}
            </div>
            <div className="text-xs font-bold text-[var(--cd-text-primary)] truncate">
              {t.roles[role]}
            </div>
          </div>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1 rounded hover:bg-[var(--cd-bg-surface-raised)] text-[var(--cd-text-muted)] hover:text-[var(--cd-text-primary)] transition-colors cursor-pointer"
          title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          <ChevronRight className={`w-4 h-4 transition-transform ${collapsed ? (lang === 'ar' ? 'rotate-180' : '') : (lang === 'ar' ? '' : 'rotate-180')}`} />
        </button>
      </div>

      {/* Nav List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        {navGroups.map((group, gIdx) => (
          <div key={gIdx} className="space-y-1">
            {!collapsed && (
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--cd-text-muted)]">
                {lang === 'ar' ? group.groupAr : group.groupEn}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.screenId === activeScreen;
              return (
                <button
                  key={item.id}
                  onClick={() => item.screenId && setActiveScreen(item.screenId)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-xs font-medium transition-colors text-start cursor-pointer group ${
                    isActive
                      ? 'bg-[var(--cd-accent-subtle)] text-[var(--cd-accent-primary)] font-semibold border-s-2 border-[var(--cd-accent-primary)]'
                      : 'text-[var(--cd-text-secondary)] hover:text-[var(--cd-text-primary)] hover:bg-[var(--cd-bg-surface-raised)]'
                  }`}
                  title={collapsed ? (lang === 'ar' ? item.labelAr : item.labelEn) : undefined}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[var(--cd-accent-primary)]' : 'text-[var(--cd-text-muted)] group-hover:text-[var(--cd-text-primary)]'}`} />
                  {!collapsed && (
                    <span className="flex-1 truncate">
                      {lang === 'ar' ? item.labelAr : item.labelEn}
                    </span>
                  )}
                  {!collapsed && item.badgeCount !== undefined && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-semibold ${
                        item.badgeType === 'ceco'
                          ? 'bg-[var(--cd-status-ceco-bg)] text-[var(--cd-status-ceco-text)] border border-[var(--cd-status-ceco-border)]'
                          : item.badgeType === 'blocked'
                          ? 'bg-[var(--cd-status-blocked-bg)] text-[var(--cd-status-blocked-text)]'
                          : item.badgeType === 'pending'
                          ? 'bg-[var(--cd-status-pending-bg)] text-[var(--cd-status-pending-text)]'
                          : 'bg-[var(--cd-bg-surface-raised)] text-[var(--cd-text-secondary)]'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Footer Info: Regulatory Certification Seal */}
      <div className="p-3 border-t border-[var(--cd-border-subtle)] text-[10px] text-[var(--cd-text-muted)]">
        {!collapsed ? (
          <div className="space-y-1 font-mono">
            <div className="flex items-center justify-between text-[var(--cd-text-secondary)]">
              <span>BAFA ICP Standard</span>
              <span className="text-emerald-400 font-bold">VERIFIED</span>
            </div>
            <div>WORM Ledger: SHA-256 #8819</div>
            <div className="text-[9px] text-[var(--cd-text-disabled)]">German Foreign Trade Act §8 AWV</div>
          </div>
        ) : (
          <div className="flex justify-center">
            <Shield className="w-4 h-4 text-emerald-400" />
          </div>
        )}
      </div>
    </aside>
  );
};
