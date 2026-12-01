'use strict';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api';
import { EmptyState, ErrorState, RiskBadge, Skeleton } from '../components/Ui';
import { Clock, AlertTriangle } from 'lucide-react';

function waitingLabel(v) {
  if (!v) return 'Unknown';
  const h = Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 3600000));
  return h < 24 ? `${h}h waiting` : `${Math.floor(h / 24)}d ${h % 24}h waiting`;
}

export default function CecoReviewQueue() {
  const { i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const [cases, setCases] = useState([]);
  const [state, setState] = useState({ loading: true, error: '' });

  async function load() {
    setState({ loading: true, error: '' });
    try {
      const r = await apiFetch('/api/v1/cases?status=AWAITING_CECO_REVIEW&page=1&page_size=100');
      setCases((r.cases || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)));
      setState({ loading: false, error: '' });
    } catch (e) { setState({ loading: false, error: e.message }); }
  }

  useEffect(() => { load(); }, []);

  if (state.loading) return <div style={{ padding: 24 }}><Skeleton rows={8} /></div>;
  if (state.error) return <div style={{ padding: 24 }}><ErrorState message={state.error} onRetry={load} /></div>;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'var(--cd-bg-page)', overflowY: 'auto' }}>

      {/* Header */}
      <div style={{ borderBottom: '1px solid var(--cd-border-default)', background: 'var(--cd-bg-surface)', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)', marginBottom: 3 }}>
            {lang === 'ar' ? 'القضايا / مسؤولية CECO' : 'Cases / CECO accountability'}
          </div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--cd-text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
            {lang === 'ar' ? 'قضايا تنتظر مراجعة CECO' : 'Cases Awaiting CECO Review'}
          </h1>
          <p style={{ fontSize: 11, color: 'var(--cd-text-muted)', margin: '3px 0 0' }}>
            {lang === 'ar' ? 'توقيعك الشخصي مطلوب قبل المتابعة. معيار BAFA ICP — مساءلة CECO.' : 'Your personal sign-off is required before these cases can proceed. BAFA ICP Criterion — CECO accountability.'}
          </p>
        </div>
        <span style={{ fontSize: 11, fontWeight: 700, fontFamily: 'var(--cd-font-mono)', padding: '4px 12px', borderRadius: 4, background: 'var(--cd-status-ceco-bg)', color: 'var(--cd-status-ceco-text)', border: '1px solid var(--cd-status-ceco-border)' }}>
          {cases.length}
        </span>
      </div>

      <div style={{ padding: 24 }}>
        {cases.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
            {cases.map(item => {
              const waitingSince = item.updated_at || item.created_at;
              const overdue = waitingSince && (Date.now() - new Date(waitingSince).getTime()) > 48 * 3600000;
              return (
                <article key={item.id} className="cd-card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                    <div>
                      <div style={{ fontSize: 9, fontFamily: 'var(--cd-font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--cd-text-muted)' }}>
                        {lang === 'ar' ? 'رقم الحالة' : 'Case Reference'}
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--cd-text-primary)', marginTop: 2 }}>{item.case_ref || item.id}</div>
                    </div>
                    <RiskBadge value={item.overall_risk || item.risk} />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--cd-text-secondary)', marginBottom: 12, fontFamily: 'var(--cd-font-mono)' }}>
                    <div><span style={{ color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'الوجهة: ' : 'Destination: '}</span>{item.destination_country || '—'}</div>
                    <div><span style={{ color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'الأطراف: ' : 'Parties: '}</span>{item.party_name || `${item.party_count || 0} recorded`}</div>
                    <div><span style={{ color: 'var(--cd-text-muted)' }}>{lang === 'ar' ? 'المنتج: ' : 'Product: '}</span>{item.product || item.product_name || 'Not recorded'}</div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTop: '1px solid var(--cd-border-subtle)' }}>
                    <span style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4, color: overdue ? '#F87171' : 'var(--cd-text-muted)', fontWeight: overdue ? 700 : 400 }}>
                      <Clock size={11} />
                      {waitingLabel(waitingSince)}{overdue && ` · ${lang === 'ar' ? 'متأخر' : 'overdue'}`}
                    </span>
                    <Link className="cd-btn cd-btn-ceco" style={{ fontSize: 11 }} to={`/cases/${item.id}#ceco-review`}>
                      {lang === 'ar' ? 'مراجعة الآن →' : 'Review now →'}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="cd-card" style={{ padding: 24 }}>
            <EmptyState
              title={lang === 'ar' ? 'لا توجد قضايا تتطلب مراجعتك' : 'No cases require your review'}
              description={lang === 'ar' ? 'برنامجك يعمل ضمن المعايير الطبيعية' : 'Your programme is operating within normal parameters'}
              action={<Link className="cd-btn cd-btn-secondary" to="/cases/registry">{lang === 'ar' ? 'فتح سجل القضايا' : 'Open case registry'}</Link>}
            />
          </div>
        )}
      </div>
    </div>
  );
}
