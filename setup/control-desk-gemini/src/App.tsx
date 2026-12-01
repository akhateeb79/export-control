import React, { useState, useEffect } from 'react';
import { UserRole, Language, ThemeMode, ScreenId } from './types';
import { TopBar } from './components/layout/TopBar';
import { Sidebar } from './components/layout/Sidebar';
import { LoginScreen } from './components/screens/LoginScreen';
import { OfficerDashboardScreen } from './components/screens/OfficerDashboardScreen';
import { CecoDashboardScreen } from './components/screens/CecoDashboardScreen';
import { CaseDetailScreen } from './components/screens/CaseDetailScreen';
import { LiveCaseMonitorScreen } from './components/screens/LiveCaseMonitorScreen';
import { BafaIcpScreen } from './components/screens/BafaIcpScreen';
import { CaseIntakeStep1Screen } from './components/screens/CaseIntakeStep1Screen';
import { CaseIntakeStep2Screen } from './components/screens/CaseIntakeStep2Screen';
import { ComplianceRegisterScreen } from './components/screens/ComplianceRegisterScreen';
import { SuperAdminScreen } from './components/screens/SuperAdminScreen';
import { DesignSystemViewer } from './components/design-system/DesignSystemViewer';

export default function App() {
  const [role, setRole] = useState<UserRole>('COMPLIANCE_ADMIN');
  const [lang, setLang] = useState<Language>('en');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [activeScreen, setActiveScreen] = useState<ScreenId>('ceco-dashboard');
  const [selectedCaseId, setSelectedCaseId] = useState<string>('case-8819');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);

  // Synchronize HTML attributes for theme and RTL
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', lang);
  }, [theme, lang]);

  // Full-screen modes: Live Monitor & Login
  if (activeScreen === 'live-monitor') {
    return (
      <LiveCaseMonitorScreen
        lang={lang}
        onExit={() => setActiveScreen(role === 'COMPLIANCE_ADMIN' ? 'ceco-dashboard' : 'officer-dashboard')}
      />
    );
  }

  if (activeScreen === 'login') {
    return (
      <LoginScreen
        lang={lang}
        onLogin={(selectedRole) => {
          setRole(selectedRole);
          if (selectedRole === 'COMPLIANCE_ADMIN') setActiveScreen('ceco-dashboard');
          else if (selectedRole === 'SUPER_ADMIN') setActiveScreen('super-admin');
          else setActiveScreen('officer-dashboard');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--cd-bg-page)] text-[var(--cd-text-primary)] transition-colors">
      {/* Top Bar adheres to 3-zone contract */}
      <TopBar
        role={role}
        setRole={setRole}
        lang={lang}
        setLang={setLang}
        theme={theme}
        setTheme={setTheme}
        activeScreen={activeScreen}
        setActiveScreen={setActiveScreen}
      />

      {/* Main Workspace with Sidebar and Active Screen Viewport */}
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          role={role}
          lang={lang}
          activeScreen={activeScreen}
          setActiveScreen={setActiveScreen}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
        />

        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {activeScreen === 'officer-dashboard' && (
            <OfficerDashboardScreen
              lang={lang}
              onSelectCase={(id) => {
                setSelectedCaseId(id);
                setActiveScreen('case-detail');
              }}
              onNavigateToIntake={() => setActiveScreen('intake-step1')}
              onNavigateToLiveMonitor={() => setActiveScreen('live-monitor')}
            />
          )}

          {activeScreen === 'ceco-dashboard' && (
            <CecoDashboardScreen
              lang={lang}
              onSelectCase={(id) => {
                setSelectedCaseId(id);
                setActiveScreen('case-detail');
              }}
              onNavigateToBafa={() => setActiveScreen('bafa-icp')}
              onNavigateToRegister={() => setActiveScreen('case-register')}
            />
          )}

          {activeScreen === 'case-detail' && (
            <CaseDetailScreen
              caseId={selectedCaseId}
              lang={lang}
              role={role}
              onBack={() => setActiveScreen(role === 'COMPLIANCE_ADMIN' ? 'ceco-dashboard' : 'officer-dashboard')}
              onNavigateToLiveMonitor={() => setActiveScreen('live-monitor')}
            />
          )}

          {activeScreen === 'bafa-icp' && (
            <BafaIcpScreen lang={lang} />
          )}

          {activeScreen === 'intake-step1' && (
            <CaseIntakeStep1Screen
              lang={lang}
              onNext={() => setActiveScreen('intake-step2')}
              onCancel={() => setActiveScreen(role === 'COMPLIANCE_ADMIN' ? 'ceco-dashboard' : 'officer-dashboard')}
            />
          )}

          {activeScreen === 'intake-step2' && (
            <CaseIntakeStep2Screen
              lang={lang}
              onBack={() => setActiveScreen('intake-step1')}
              onSubmitToPipeline={() => setActiveScreen('live-monitor')}
            />
          )}

          {activeScreen === 'case-register' && (
            <ComplianceRegisterScreen
              lang={lang}
              onSelectCase={(id) => {
                setSelectedCaseId(id);
                setActiveScreen('case-detail');
              }}
            />
          )}

          {activeScreen === 'super-admin' && (
            <SuperAdminScreen lang={lang} />
          )}

          {activeScreen === 'design-system' && (
            <DesignSystemViewer lang={lang} />
          )}
        </main>
      </div>
    </div>
  );
}
