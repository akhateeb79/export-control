import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { clearSession, getSession, setSession } from './lib/auth';
import { apiFetch, bootstrapSession, logout } from './lib/api';
import { errorMessage } from './lib/errorMessage';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import Login from './pages/Login';
import Setup from './pages/Setup';
import Dashboard from './pages/Dashboard';
import CaseDetail from './pages/CaseDetail';
import NewCase from './pages/NewCase';
import ManualCase from './pages/ManualCase';
import Admin from './pages/Admin';
import AdminDashboard from './pages/AdminDashboard';
import Parties from './pages/Parties';
import PartyDetail from './pages/PartyDetail';
import ICPDashboard from './pages/ICPDashboard';
import ICPSetup from './pages/ICPSetup';
import ICPStaff from './pages/ICPStaff';
import ICPAudit from './pages/ICPAudit';
import ICPLicences from './pages/ICPLicences';
import ICPIttPolicy from './pages/ICPIttPolicy';
import ICPSelfDisclosures from './pages/ICPSelfDisclosures';
import ICPAuditReadiness from './pages/ICPAuditReadiness';
import ReportsPage from './pages/ReportsPage';
import CaseRegistry from './pages/CaseRegistry';
import CecoReviewQueue from './pages/CecoReviewQueue';
import Whistleblower from './pages/Whistleblower';
import Settings from './pages/Settings';
import Intelligence from './pages/Intelligence';
import Notifications from './pages/Notifications';
import Organisation from './pages/Organisation';
import ComplianceCalendar from './pages/ComplianceCalendar';
import Onboarding from './pages/Onboarding';
import DocumentLibrary from './pages/DocumentLibrary';
import PartyRiskProfile from './pages/PartyRiskProfile';
import CaseMonitor from './pages/CaseMonitor';
import PlatformMonitor from './pages/PlatformMonitor';
import RecommendedActions from './pages/RecommendedActions';

function RetentionAcknowledgement({ onSessionUpdate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function acknowledge() {
    setBusy(true); setError('');
    try {
      const result = await apiFetch('/api/v1/tenants/retention-acknowledge', { method: 'POST' });
      if (result?.user) onSessionUpdate(setSession(result.user));
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally { setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/85 p-5" role="dialog" aria-modal="true" aria-labelledby="retention-title">
      <section className="panel w-full max-w-lg">
        <p className="eyebrow">Required compliance action</p>
        <h2 id="retention-title" className="mt-3 text-xl font-semibold text-white">Records retention acknowledgement</h2>
        <p className="mt-4 text-sm leading-6 text-slate-300">Please acknowledge that compliance case records and supporting documents must be retained in accordance with your organisation's approved retention policy and applicable regulatory requirements.</p>
        {error && <div className="callout callout-danger mt-4">{error}</div>}
        <button className="button-primary mt-6 w-full" disabled={busy} onClick={acknowledge}>{busy ? 'Recording acknowledgement…' : 'I acknowledge the retention requirement'}</button>
      </section>
    </div>
  );
}

function Shell({ session, onSignOut, onSessionUpdate }) {
  const location = useLocation();
  const { role, tenant_id } = session.user;
  const isSuperAdmin    = role === 'SUPER_ADMIN';
  const isPlatformAdmin = isSuperAdmin && tenant_id == null;
  const isAdmin         = ['CLIENT_ADMIN', 'SUPER_ADMIN'].includes(role);
  const isIcpAdmin      = role === 'COMPLIANCE_ADMIN';
  const isIcpOfficer    = role === 'COMPLIANCE_OFFICER';
  const isViewer        = role === 'COMPLIANCE_VIEWER';
  const needsRetention  = isIcpAdmin && tenant_id != null && session.user.retention_acknowledged !== true;

  if (['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'SUPER_ADMIN'].includes(role) &&
      location.pathname.startsWith('/cases/') && location.pathname.endsWith('/monitor')) {
    const monitorId = location.pathname.split('/')[2];
    if (monitorId && monitorId !== 'undefined') {
      return <div className="min-h-screen bg-ink text-slate-100"><CaseMonitor /></div>;
    }
  }

  return (
    <div className="shell">
      {needsRetention && <RetentionAcknowledgement onSessionUpdate={onSessionUpdate} />}
      <Sidebar role={role} user={session.user} onSignOut={onSignOut} />
      <div className="main-content">
        <TopBar user={session.user} onSignOut={onSignOut} />
        <main className="page-content">
          <Routes>
            <Route path="/" element={isPlatformAdmin ? <Navigate to="/admin/dashboard/overview" replace /> : <Dashboard />} />
            <Route path="/cases/registry" element={(isIcpAdmin || isIcpOfficer || isViewer) && !isPlatformAdmin ? <CaseRegistry session={session} onSessionUpdate={onSessionUpdate} /> : <Navigate to="/" replace />} />
            <Route path="/recommended-actions" element={(isIcpAdmin || isIcpOfficer || isViewer) && !isPlatformAdmin ? <RecommendedActions /> : <Navigate to="/" replace />} />
            <Route path="/cases/ceco-review" element={isIcpAdmin && !isPlatformAdmin ? <CecoReviewQueue /> : <Navigate to="/" replace />} />
            <Route path="/cases/new" element={isPlatformAdmin || isViewer ? <Navigate to="/" replace /> : <NewCase />} />
            <Route path="/cases/new/manual" element={isPlatformAdmin || isViewer ? <Navigate to="/" replace /> : <ManualCase />} />
            <Route path="/cases/:id" element={isPlatformAdmin ? <Navigate to="/admin/dashboard/overview" replace /> : <CaseDetail />} />
            <Route path="/parties" element={isPlatformAdmin ? <Navigate to="/admin/dashboard/overview" replace /> : <Parties />} />
            <Route path="/parties/:id/risk" element={!isPlatformAdmin ? <PartyRiskProfile /> : <Navigate to="/" replace />} />
            <Route path="/parties/:id" element={(isIcpAdmin || isIcpOfficer || isViewer) && !isPlatformAdmin ? <PartyDetail /> : <Navigate to="/parties" replace />} />
            <Route path="/calendar" element={!isPlatformAdmin ? <ComplianceCalendar /> : <Navigate to="/" replace />} />
            <Route path="/documents" element={!isPlatformAdmin ? <DocumentLibrary /> : <Navigate to="/" replace />} />
            <Route path="/onboarding" element={!isPlatformAdmin && !isViewer ? <Onboarding /> : <Navigate to="/" replace />} />
            <Route path="/reports" element={(isPlatformAdmin || isIcpAdmin || isIcpOfficer || isViewer) ? <ReportsPage session={session} /> : <Navigate to="/" replace />} />
            <Route path="/icp" element={(isIcpAdmin || isIcpOfficer) && !isPlatformAdmin ? <ICPDashboard /> : <Navigate to="/" replace />} />
            <Route path="/icp/setup" element={isIcpAdmin && !isPlatformAdmin ? <ICPSetup /> : <Navigate to="/icp" replace />} />
            <Route path="/icp/staff" element={isIcpAdmin && !isPlatformAdmin ? <ICPStaff /> : <Navigate to="/icp" replace />} />
            <Route path="/icp/audit" element={isIcpAdmin && !isPlatformAdmin ? <ICPAudit /> : <Navigate to="/icp" replace />} />
            <Route path="/icp/licences" element={(isIcpAdmin || isIcpOfficer) && !isPlatformAdmin ? <ICPLicences /> : <Navigate to="/icp" replace />} />
            <Route path="/icp/itt-policy" element={isIcpAdmin && !isPlatformAdmin ? <ICPIttPolicy /> : <Navigate to="/icp" replace />} />
            <Route path="/icp/self-disclosures" element={isIcpAdmin && !isPlatformAdmin ? <ICPSelfDisclosures /> : <Navigate to="/icp" replace />} />
            <Route path="/icp/audit-readiness" element={(isIcpAdmin || isIcpOfficer) && !isPlatformAdmin ? <ICPAuditReadiness /> : <Navigate to="/icp" replace />} />
            <Route path="/intelligence" element={isIcpAdmin && !isPlatformAdmin ? <Intelligence /> : <Navigate to="/" replace />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/settings" element={<Settings onSessionUpdate={onSessionUpdate} />} />
            <Route path="/admin/organisation" element={isIcpAdmin || (isAdmin && !isPlatformAdmin) ? <Organisation /> : <Navigate to="/" replace />} />
            <Route path="/admin" element={isAdmin && !isPlatformAdmin ? <Admin session={session} /> : <Navigate to={isPlatformAdmin ? '/admin/dashboard/overview' : '/'} replace />} />
            <Route path="/admin/dashboard/*" element={isSuperAdmin ? <AdminDashboard session={session} onSignOut={onSignOut} /> : <Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to={isPlatformAdmin ? '/admin/dashboard/overview' : '/'} replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const isPublicWhistleblower = location.pathname === '/whistleblower';
  const [session, setSessionState] = useState(getSession);
  const [checkingSession, setCheckingSession] = useState(() => !getSession() && !isPublicWhistleblower);

  useEffect(() => {
    if (isPublicWhistleblower) { setCheckingSession(false); return undefined; }
    if (session) return undefined;
    let active = true;
    bootstrapSession()
      .then((nextSession) => { if (active) setSessionState(nextSession); })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, [isPublicWhistleblower, session]);

  async function signOut() {
    try { await logout(); } finally { clearSession(); setSessionState(null); }
  }

  if (checkingSession) return (
    <main className="min-h-screen bg-ink text-slate-100 grid place-items-center">
      <p className="text-sm text-slate-400">Restoring secure session…</p>
    </main>
  );

  if (!session) return (
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/whistleblower" element={<Whistleblower />} />
      <Route path="*" element={<Login onAuthenticated={setSessionState} />} />
    </Routes>
  );

  if (session.user.role === 'SUPER_ADMIN' && session.user.tenant_id == null) return (
    <Routes>
      <Route path="/whistleblower" element={<Whistleblower />} />
      <Route path="/settings" element={<Settings onSessionUpdate={setSessionState} />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/reports" element={<ReportsPage session={session} />} />
      <Route path="/cases/:id/monitor" element={<div className="min-h-screen bg-ink text-slate-100"><CaseMonitor /></div>} />
      <Route path="/admin/dashboard/*" element={<AdminDashboard session={session} onSignOut={signOut} />} />
      <Route path="*" element={<Navigate to="/admin/dashboard/overview" replace />} />
    </Routes>
  );

  return <Shell session={session} onSignOut={signOut} onSessionUpdate={setSessionState} />;
}
