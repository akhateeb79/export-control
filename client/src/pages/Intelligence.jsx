'use strict';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, apiFetchRaw } from '../lib/api';
import { EmptyState, ErrorState, Skeleton, Toast } from '../components/Ui';
import { Brain, Download, RefreshCw, TrendingUp } from 'lucide-react';

const Page = ({ children }) => (
  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto', padding: 24 }}>
    {children}
  </div>
);

const Card = ({ children, style }) => (
  <div className="cd-card" style={{ padding: 20, marginBottom: 16, ...style }}>{children}</div>
);

const PageHeader = ({ title, subtitle, eyebrow, actions }) => (
  <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '-24px -24px 24px' }}>
    <div>
      <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>{eyebrow}</div>
      <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>{title}</h1>
      {subtitle && <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>{subtitle}</p>}
    </div>
    {actions && <div style={{ display: 'flex', gap: 8 }}>{actions}</div>}
  </div>
);

export default function Intelligence() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const [data, setData] = useState({ report: null, history: [] });
  const [state, setState] = useState({ loading: true, busy: false, error: '' });
  const [toast, setToast] = useState(null);

  async function load() {
    setState(s => ({ ...s, loading: true, error: '' }));
    try {
      const [latest, history] = await Promise.all([
        apiFetch('/api/v1/intelligence/latest'),
        apiFetch('/api/v1/intelligence/history'),
      ]);
      setData({ report: latest.report, history: history.reports || [] });
      setState(s => ({ ...s, loading: false }));
    } catch (e) { setState({ loading: false, busy: false, error: e.message }); }
  }

  useEffect(() => { load(); }, []);

  async function generate() {
    setState(s => ({ ...s, busy: true, error: '' }));
    try {
      await apiFetch('/api/v1/intelligence/generate', { method: 'POST' });
      setToast({ message: lang === 'ar' ? 'تم إنشاء تقرير الاستخبارات.' : 'New intelligence report generated.', tone: 'success' });
      await load();
    } catch (e) { setState(s => ({ ...s, busy: false, error: e.message })); }
  }

  async function download(report) {
    const response = await apiFetchRaw(`/api/v1/intelligence/${report.id}/pdf`);
    if (!response.ok) { setToast({ message: lang === 'ar' ? 'تعذّر تنزيل التقرير.' : 'The report PDF could not be downloaded.', tone: 'error' }); return; }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = `intelligence-report-${report.period_end}.pdf`;
    link.click(); URL.revokeObjectURL(link.href);
  }

  if (state.loading) return <Page><Skeleton rows={9} /></Page>;
  if (state.error && !data.report) return <Page><ErrorState message={state.error} onRetry={load} /></Page>;

  const body = data.report?.report_body || {};

  return (
    <Page>
      <PageHeader
        eyebrow={lang === 'ar' ? 'دعم القرار / BAFA' : 'AI decision support / BAFA'}
        title={lang === 'ar' ? 'استخبارات الامتثال BAFA' : 'BAFA Compliance Intelligence'}
        subtitle={lang === 'ar' ? 'تحليل محفظة مدعوم بالذكاء الاصطناعي. للمراجعة الداخلية فقط.' : 'AI-generated portfolio analysis. Updated on demand. Not for regulatory submission.'}
        actions={<>
          <button className="cd-btn cd-btn-primary" disabled={state.busy} onClick={generate}>
            <RefreshCw size={13} style={{ animation: state.busy ? 'spin 1s linear infinite' : 'none' }} />
            {state.busy ? (lang === 'ar' ? 'جارٍ الإنشاء…' : 'Generating…') : (lang === 'ar' ? 'إنشاء تقرير جديد' : 'Generate new report')}
          </button>
          {data.report && (
            <button className="cd-btn cd-btn-secondary" onClick={() => download(data.report)}>
              <Download size={13} /> {lang === 'ar' ? 'تصدير PDF' : 'Export PDF'}
            </button>
          )}
        </>}
      />

      {state.error && (
        <div style={{ padding: '10px 14px', borderRadius: 6, background: 'var(--cd-status-blocked-bg)', border: '1px solid var(--cd-status-blocked-border)', color: 'var(--cd-status-blocked-text)', fontSize: 12, marginBottom: 16 }}>
          {state.error}
        </div>
      )}

      {!data.report ? (
        <Card>
          <EmptyState
            title={lang === 'ar' ? 'لا يوجد تقرير بعد' : 'No intelligence report yet'}
            description={lang === 'ar' ? 'أنشئ تحليل محفظة 90 يوماً للمسؤول التنفيذي.' : 'Generate a 90-day portfolio analysis for the CECO.'}
            action={<button className="cd-btn cd-btn-primary" onClick={generate}>{lang === 'ar' ? 'إنشاء تقرير' : 'Generate report'}</button>}
          />
        </Card>
      ) : (
        <>
          {/* Risk trend hero */}
          <Card style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 4 }}>
                {lang === 'ar' ? 'اتجاه المخاطر' : 'Risk Trend'}
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--cd-text-primary)', fontFamily: 'var(--cd-font-mono)' }}>
                <TrendingUp size={16} style={{ display: 'inline', marginRight: 8, color: 'var(--cd-accent-primary)' }} />
                {data.report.risk_trend || 'Stable'}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--cd-text-muted)' }}>
              <div>{lang === 'ar' ? 'تم الإنشاء:' : 'Generated:'} {new Date(data.report.generated_at).toLocaleString()}</div>
              <div>{lang === 'ar' ? 'نهاية الفترة:' : 'Period ending:'} {data.report.period_end}</div>
            </div>
          </Card>

          {/* Executive summary */}
          <Card>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', marginBottom: 12 }}>{lang === 'ar' ? 'الملخص التنفيذي' : 'Executive Summary'}</div>
            <div style={{ fontSize: 12, color: 'var(--cd-text-secondary)', lineHeight: 1.7 }}>
              {String(body.executive_summary || '').split(/\n{2,}/).map((p, i) => <p key={i} style={{ margin: '0 0 10px' }}>{p}</p>)}
            </div>
          </Card>

          {/* Top recommendations */}
          <Card>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', marginBottom: 12 }}>{lang === 'ar' ? 'أهم التوصيات' : 'Top Recommendations'}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
              {(body.top_recommendations || []).slice(0, 3).map((item, i) => (
                <div key={i} style={{ padding: 14, borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--cd-text-primary)', marginBottom: 6 }}>{item.action}</div>
                  <span className="cd-badge cd-badge-ai" style={{ marginBottom: 6 }}>{item.responsible_role || 'Compliance'}</span>
                  <div style={{ fontSize: 11, color: 'var(--cd-text-secondary)', lineHeight: 1.6 }}>{item.rationale}</div>
                </div>
              ))}
            </div>
          </Card>

          {/* ICP commentary */}
          <Card>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', marginBottom: 12 }}>{lang === 'ar' ? 'تعليق ICP' : 'ICP Commentary'}</div>
            <div style={{ fontSize: 12, color: 'var(--cd-text-secondary)', lineHeight: 1.7 }}>
              {body.icp_commentary || (lang === 'ar' ? 'لا يوجد تعليق في هذا التقرير.' : 'No ICP commentary was included in this report.')}
            </div>
            <div style={{ fontSize: 10, color: 'var(--cd-text-muted)', marginTop: 12 }}>
              {lang === 'ar' ? 'هذا التقرير لأغراض دعم القرار فقط وليس تقديماً تنظيمياً.' : 'This report is decision support only and is not a regulatory submission.'}
            </div>
          </Card>

          {/* Previous reports */}
          {data.history.length > 0 && (
            <Card>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--cd-text-primary)', marginBottom: 12 }}>{lang === 'ar' ? 'التقارير السابقة' : 'Previous Reports'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {data.history.map(r => (
                  <button key={r.id} onClick={() => setData(d => ({ ...d, report: r }))} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 6, background: 'var(--cd-bg-surface-raised)', border: '1px solid var(--cd-border-default)', cursor: 'pointer', fontSize: 11, color: 'var(--cd-text-secondary)', textAlign: 'left' }}>
                    <span style={{ fontFamily: 'var(--cd-font-mono)' }}>{r.period_start} → {r.period_end}</span>
                    <span>{r.risk_trend || '—'}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </Page>
  );
}
