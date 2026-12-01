import React, { useState } from 'react';
import { Language, UserRole } from '../../types';
import { getT } from '../../i18n';
import { 
  ShieldCheck, 
  Lock, 
  KeyRound, 
  AlertTriangle, 
  CheckCircle2, 
  ArrowRight,
  Fingerprint
} from 'lucide-react';

interface LoginScreenProps {
  lang: Language;
  onLogin: (role: UserRole) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ lang, onLogin }) => {
  const t = getT(lang);
  const [selectedRole, setSelectedRole] = useState<UserRole>('COMPLIANCE_ADMIN');
  const [email, setEmail] = useState('dr.khalid.al-mansoor@controldesk.ae');
  const [hardwareKeyActive, setHardwareKeyActive] = useState(true);
  const [attestationAccepted, setAttestationAccepted] = useState(true);

  return (
    <div className="min-h-screen bg-[var(--cd-bg-page)] flex flex-col justify-center items-center p-4">
      {/* Background Architectural Grid Pattern */}
      <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:24px_24px] opacity-40 pointer-events-none" />

      <div className="w-full max-w-md relative z-10">
        {/* Top Regulatory Authority Lockup */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-lg bg-[var(--cd-accent-primary)]/15 border border-[var(--cd-accent-primary)]/30 text-[var(--cd-accent-primary)] mb-3">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--cd-text-primary)]">
            Control Desk
          </h1>
          <p className="text-xs text-[var(--cd-text-muted)] mt-1 font-mono">
            {lang === 'ar' ? 'نظام تشغيل الرقابة على الصادرات والامتثال التجاري' : 'Export Control & Trade Compliance Operating System'}
          </p>
        </div>

        {/* High-Assurance Login Card */}
        <div className="cd-card p-6 border border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] shadow-lg space-y-4">
          <div className="border-b border-[var(--cd-border-subtle)] pb-3">
            <h2 className="text-sm font-semibold text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'بوابة التحقق الأمني عالي الحماية' : 'High-Assurance Regulatory Authentication'}
            </h2>
            <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
              {lang === 'ar' ? 'مخصص للضباط والمسؤولين المعتمدين تحت طائلة المسؤولية القانونية.' : 'Restricted to certified compliance officers under strict statutory liability.'}
            </p>
          </div>

          {/* Persona / Role Selector */}
          <div>
            <label className="block text-xs font-semibold text-[var(--cd-text-secondary)] mb-1.5">
              {lang === 'ar' ? 'اختر هوية المسؤول' : 'Designated Regulatory Officer'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedRole('COMPLIANCE_ADMIN');
                  setEmail('dr.khalid.ceco@controldesk.ae');
                }}
                className={`p-2.5 rounded border text-start transition-all cursor-pointer ${
                  selectedRole === 'COMPLIANCE_ADMIN'
                    ? 'border-[var(--cd-status-ceco-border)] bg-[var(--cd-status-ceco-bg)] text-[var(--cd-status-ceco-text)]'
                    : 'border-[var(--cd-border-default)] bg-[var(--cd-bg-surface-raised)] text-[var(--cd-text-secondary)]'
                }`}
              >
                <div className="text-xs font-bold leading-tight">CECO / Admin</div>
                <div className="text-[10px] opacity-80 mt-0.5">Personal Legal Liability</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedRole('COMPLIANCE_OFFICER');
                  setEmail('tariq.al-humaid@controldesk.ae');
                }}
                className={`p-2.5 rounded border text-start transition-all cursor-pointer ${
                  selectedRole === 'COMPLIANCE_OFFICER'
                    ? 'border-[var(--cd-accent-primary)] bg-[var(--cd-accent-subtle)] text-[var(--cd-accent-primary)]'
                    : 'border-[var(--cd-border-default)] bg-[var(--cd-bg-surface-raised)] text-[var(--cd-text-secondary)]'
                }`}
              >
                <div className="text-xs font-bold leading-tight">Compliance Officer</div>
                <div className="text-[10px] opacity-80 mt-0.5">Daily Case Determination</div>
              </button>
            </div>
          </div>

          {/* Email / Officer ID */}
          <div>
            <label className="block text-xs font-semibold text-[var(--cd-text-secondary)] mb-1">
              {lang === 'ar' ? 'البريد الإلكتروني للجهة الرقابية' : 'Official Officer Credential'}
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="cd-input font-mono text-xs"
            />
          </div>

          {/* Hardware FIDO2 / YubiKey Emulation */}
          <div className="p-3 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Fingerprint className="w-4 h-4 text-emerald-400" />
              <div>
                <div className="text-xs font-semibold text-[var(--cd-text-primary)]">
                  {lang === 'ar' ? 'مفتاح الأمان المشفر FIDO2 (YubiKey)' : 'Hardware Token (FIDO2 / mTLS)'}
                </div>
                <div className="text-[10px] text-emerald-400 font-mono">
                  {lang === 'ar' ? 'متصل ومشفر: YUBI-9921-GULF' : 'HARDWARE KEY DETECTED · YUBI-9921'}
                </div>
              </div>
            </div>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              ACTIVE
            </span>
          </div>

          {/* Legal Warning Notice */}
          <div className="p-3 rounded bg-[var(--cd-status-ceco-bg)] border border-[var(--cd-status-ceco-border)] text-[var(--cd-status-ceco-text)] text-[11px] leading-relaxed">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">
                  {lang === 'ar' ? 'إقرار المسؤولية الجنائية (§18/19 AWG):' : 'Statutory Criminal Liability Notice:'}
                </span>{' '}
                {lang === 'ar'
                  ? 'تسجيل الدخول يثبت صفتك الرقابية. كافة القرارات تسجل في سجل تدقيق تشفيري غير قابل للإلغاء.'
                  : 'Access authenticated under the German Foreign Trade Act (AWG). All decisions are cryptographically signed.'}
              </div>
            </div>
          </div>

          {/* Attestation Checkbox */}
          <label className="flex items-center gap-2 text-xs text-[var(--cd-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={attestationAccepted}
              onChange={(e) => setAttestationAccepted(e.target.checked)}
              className="rounded border-[var(--cd-border-default)] accent-[var(--cd-accent-primary)]"
            />
            <span>
              {lang === 'ar' ? 'أقر بصفتي الرسمية والمسؤولية القانونية' : 'I acknowledge regulatory duties & legal accountability'}
            </span>
          </label>

          {/* Submit Button */}
          <button
            onClick={() => onLogin(selectedRole)}
            disabled={!attestationAccepted}
            className="w-full cd-btn cd-btn-primary py-2.5 text-xs font-semibold justify-center"
          >
            <span>{lang === 'ar' ? 'تسجيل الدخول والتفويض الرقابي' : 'Authenticate & Open Operating System'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Footer Audit Assurance */}
        <div className="text-center mt-4 text-[10px] text-[var(--cd-text-muted)] font-mono">
          BAFA ICP Audited · ISO 27001 Compliant · 256-Bit Hardware Encryption
        </div>
      </div>
    </div>
  );
};
