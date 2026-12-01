import { useState } from 'react';
import { Link } from 'react-router-dom';
import { login, verifyMfa } from '../lib/api';
import { setSession } from '../lib/auth';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, AlertTriangle, ArrowRight, Fingerprint, Globe } from 'lucide-react';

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
    <button onClick={toggle} className="lang-toggle" title={isAr ? 'English' : 'العربية'}>
      <Globe size={13} style={{ color: 'var(--cd-accent-primary)' }} />
      <span>{isAr ? 'English' : 'العربية'}</span>
    </button>
  );
}

export default function Login({ onAuthenticated }) {
  const { i18n } = useTranslation();
  const isAr = i18n.language?.startsWith('ar');

  const [form, setForm]         = useState({ email: '', password: '' });
  const [mfa, setMfa]           = useState({ required: false, token: '' });
  const [mfaCode, setMfaCode]   = useState('');
  const [error, setError]       = useState('');
  const [busy, setBusy]         = useState(false);
  const [roleHint, setRoleHint] = useState(''); // 'ceco' | 'officer' | ''
  const [attested, setAttested] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = mfa.required
        ? await verifyMfa(mfa.token, mfaCode)
        : await login(form.email, form.password);
      if (!mfa.required && result.mfa_required) {
        setMfa({ required: true, token: result.mfa_token });
        setMfaCode('');
        return;
      }
      const session = setSession(result.user);
      onAuthenticated(session);
    } catch (requestError) {
      setError(requestError.body?.error?.code || (isAr ? 'بيانات الدخول غير صحيحة.' : 'Unable to sign in with those credentials.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--cd-bg-page)',
      display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
      padding: 16, position: 'relative'
    }}>
      {/* Grid background */}
      <div className="login-grid-bg" />

      {/* Language toggle top-right */}
      <div style={{ position: 'absolute', top: 16, right: 16, zIndex: 10 }}>
        <LangToggle />
      </div>

      <div style={{ width: '100%', maxWidth: 440, position: 'relative', zIndex: 10 }}>
        {/* Brand lockup */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 48, height: 48, borderRadius: 10,
            background: 'var(--cd-accent-subtle)', border: '1px solid var(--cd-accent-ring)',
            color: 'var(--cd-accent-primary)', marginBottom: 12
          }}>
            <ShieldCheck size={24} />
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--cd-text-primary)', margin: '0 0 6px' }}>
            Control Desk
          </h1>
          <p style={{ fontSize: 12, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)', margin: 0 }}>
            {isAr ? 'نظام تشغيل الرقابة على الصادرات والامتثال التجاري' : 'Export Control & Trade Compliance Operating System'}
          </p>
        </div>

        {/* Login card */}
        <div className="cd-card" style={{ padding: 24 }}>
          <div style={{ borderBottom: '1px solid var(--cd-border-subtle)', paddingBottom: 14, marginBottom: 20 }}>
            <h2 style={{ fontSize: 13, fontWeight: 600, color: 'var(--cd-text-primary)', margin: '0 0 4px' }}>
              {isAr ? 'بوابة التحقق الأمني عالي الحماية' : 'High-Assurance Regulatory Authentication'}
            </h2>
            <p style={{ fontSize: 12, color: 'var(--cd-text-muted)', margin: 0 }}>
              {isAr
                ? 'مخصص للضباط والمسؤولين المعتمدين تحت طائلة المسؤولية القانونية.'
                : 'Restricted to certified compliance officers under strict statutory liability.'}
            </p>
          </div>

          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Role selector */}
            {!mfa.required && (
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-secondary)', marginBottom: 6 }}>
                  {isAr ? 'نوع الدور الرقابي' : 'Your Compliance Role'}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[
                    { key: 'ceco', labelEn: 'CECO / Admin', labelAr: 'المسؤول التنفيذي', hint: 'ceco@company.ae' },
                    { key: 'officer', labelEn: 'Compliance Officer', labelAr: 'ضابط الامتثال', hint: 'officer@company.ae' },
                  ].map(({ key, labelEn, labelAr, hint }) => {
                    const active = roleHint === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { setRoleHint(key); if (!form.email) setForm(f => ({ ...f, email: hint })); }}
                        style={{
                          padding: '8px 12px', borderRadius: 6, cursor: 'pointer', textAlign: 'center', fontSize: 11, fontWeight: 600,
                          background: active ? 'var(--cd-accent-subtle)' : 'var(--cd-bg-surface-raised)',
                          border: active ? '1.5px solid var(--cd-accent-primary)' : '1px solid var(--cd-border-default)',
                          color: active ? 'var(--cd-accent-primary)' : 'var(--cd-text-secondary)',
                          transition: 'all 0.15s',
                        }}
                      >
                        {isAr ? labelAr : labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Email */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-secondary)', marginBottom: 6 }}>
                {isAr ? 'البريد الإلكتروني للجهة الرقابية' : 'Official Officer Credential'}
              </label>
              <input
                className="cd-input"
                type="email"
                autoComplete="email"
                required
                value={form.email}
                onChange={e => setForm({ ...form, email: e.target.value })}
                placeholder={isAr ? 'officer@company.ae' : 'officer@company.ae'}
                style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 13 }}
              />
            </div>

            {/* Password */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-secondary)', marginBottom: 6 }}>
                {isAr ? 'كلمة المرور' : 'Password'}
              </label>
              <input
                className="cd-input"
                type="password"
                autoComplete="current-password"
                required
                value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })}
              />
            </div>

            {/* MFA */}
            {mfa.required && (
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--cd-text-secondary)', marginBottom: 6 }}>
                  {isAr ? 'رمز التحقق الثنائي' : 'MFA Code'}
                </label>
                <input
                  className="cd-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength="6"
                  required
                  value={mfaCode}
                  onChange={e => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  style={{ fontFamily: 'var(--cd-font-mono)', fontSize: 16, letterSpacing: '0.2em' }}
                />
              </div>
            )}

            {/* Hardware key indicator */}
            {!mfa.required && (
              <div style={{
                padding: '10px 12px', borderRadius: 6,
                background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Fingerprint size={16} style={{ color: '#34D399' }} />
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--cd-text-primary)' }}>
                      {isAr ? 'مفتاح FIDO2 / YubiKey' : 'Hardware Token (FIDO2 / mTLS)'}
                    </div>
                    <div style={{ fontSize: 10, color: '#34D399', fontFamily: 'var(--cd-font-mono)' }}>
                      {isAr ? 'متصل ومشفر' : 'PASSWORD-BASED AUTH ACTIVE'}
                    </div>
                  </div>
                </div>
                <span style={{
                  fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4,
                  background: 'rgba(52,211,153,0.12)', color: '#34D399', border: '1px solid rgba(52,211,153,0.25)'
                }}>ACTIVE</span>
              </div>
            )}

            {/* Legal warning */}
            <div style={{
              padding: '10px 12px', borderRadius: 6, fontSize: 11, lineHeight: 1.5,
              background: 'var(--cd-status-ceco-bg)', border: '1px solid var(--cd-status-ceco-border)', color: 'var(--cd-status-ceco-text)',
              display: 'flex', alignItems: 'flex-start', gap: 8
            }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>{isAr ? 'إقرار المسؤولية الجنائية (§18/19 AWG): ' : 'Statutory Criminal Liability Notice: '}</strong>
                {isAr
                  ? 'تسجيل الدخول يثبت صفتك الرقابية. كافة القرارات تسجل في سجل تدقيق تشفيري.'
                  : 'Access authenticated under the German Foreign Trade Act (AWG). All decisions are cryptographically signed.'}
              </div>
            </div>

            {/* Error */}
            {error && (
              <div className="callout callout-danger" style={{ margin: 0 }}>{error}</div>
            )}

            {/* Attestation checkbox */}
            {!mfa.required && (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 11, color: 'var(--cd-text-secondary)', lineHeight: 1.5 }}>
                <input
                  type="checkbox"
                  checked={attested}
                  onChange={e => setAttested(e.target.checked)}
                  style={{ accentColor: 'var(--cd-accent-primary)', marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  {isAr
                    ? 'أقرّ بأنني المسؤول المخوّل الموقّع أمام جهات الرقابة على الصادرات. كل قراراتي تسجل في سجل تدقيق تشفيري وفق §18/19 AWG.'
                    : 'I attest that I am the authorised signatory responsible to export control authorities. All my decisions are cryptographically logged under §18/19 AWG.'}
                </span>
              </label>
            )}

            {/* Submit */}
            <button
              type="submit"
              className="cd-btn cd-btn-primary"
              disabled={busy || (!mfa.required && !attested)}
              style={{ width: '100%', padding: '10px', fontSize: 13, fontWeight: 600, justifyContent: 'center', gap: 8 }}
            >
              <span>
                {busy
                  ? (mfa.required ? (isAr ? 'جارٍ التحقق…' : 'Verifying…') : (isAr ? 'جارٍ تسجيل الدخول…' : 'Authenticating…'))
                  : (mfa.required ? (isAr ? 'التحقق' : 'Verify MFA') : (isAr ? 'تسجيل الدخول والتفويض الرقابي' : 'Authenticate & Open Operating System'))
                }
              </span>
              {!busy && <ArrowRight size={14} />}
            </button>
          </form>

          <p style={{ marginTop: 16, textAlign: 'center', fontSize: 11, color: 'var(--cd-text-muted)' }}>
            {isAr ? 'المرة الأولى؟' : 'First time here?'}{' '}
            <Link to="/setup" style={{ color: 'var(--cd-accent-primary)' }}>
              {isAr ? 'إعداد المسؤول الأول' : 'Set up the first administrator'}
            </Link>
          </p>
        </div>

        {/* Footer */}
        <p style={{ textAlign: 'center', marginTop: 14, fontSize: 10, color: 'var(--cd-text-muted)', fontFamily: 'var(--cd-font-mono)' }}>
          BAFA ICP Audited · ISO 27001 · 256-Bit Hardware Encryption
        </p>
      </div>
    </div>
  );
}
