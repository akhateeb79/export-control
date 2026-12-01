import React, { useState } from 'react';
import { Language } from '../../types';
import { getT } from '../../i18n';
import { 
  BookOpen, 
  Palette, 
  Type, 
  Layers, 
  Box, 
  Layout, 
  Compass, 
  Languages, 
  Sparkles, 
  ShieldCheck, 
  FileCode, 
  HelpCircle,
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Copy,
  Check
} from 'lucide-react';

interface DesignSystemViewerProps {
  lang: Language;
}

export const DesignSystemViewer: React.FC<DesignSystemViewerProps> = ({ lang }) => {
  const t = getT(lang);
  const [activeTab, setActiveTab] = useState<
    'philosophy' | 'colors' | 'typography' | 'spacing' | 'components' | 'layouts' | 'navigation' | 'bilingual' | 'motion' | 'accessibility' | 'css' | 'rationale'
  >('colors');

  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedToken(text);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const colorTokens = [
    {
      variable: '--cd-bg-page',
      dark: '#0A0E17',
      light: '#F8FAFC',
      role: 'Page canvas',
      whenToUse: 'Root page background only',
      whenNotToUse: 'Never on cards or popovers',
    },
    {
      variable: '--cd-bg-surface',
      dark: '#111726',
      light: '#FFFFFF',
      role: 'Primary container / card surface',
      whenToUse: 'Cards, panels, sidebars, headers',
      whenNotToUse: 'Page background or hover states',
    },
    {
      variable: '--cd-bg-surface-raised',
      dark: '#182033',
      light: '#F1F5F9',
      role: 'Elevated surface & inputs',
      whenToUse: 'Form fields, table headers, active items',
      whenNotToUse: 'Main page canvas',
    },
    {
      variable: '--cd-status-approved-text',
      dark: '#34D399 (#10B981)',
      light: '#059669',
      role: 'Approved / Clear / Compliant',
      whenToUse: 'Verified zero-hit screening, valid EUC',
      whenNotToUse: 'Never for mere informative tags',
    },
    {
      variable: '--cd-status-blocked-text',
      dark: '#F87171 (#EF4444)',
      light: '#DC2626',
      role: 'Blocked / Sanctioned / Prohibited',
      whenToUse: 'BIS/OFAC positive match, export denial',
      whenNotToUse: 'Minor validation warnings or typos',
    },
    {
      variable: '--cd-status-pending-text',
      dark: '#FBBF24 (#F59E0B)',
      light: '#D97706',
      role: 'Pending / Review / Warning',
      whenToUse: 'Phonetic match, missing consular stamp',
      whenNotToUse: 'Confirmed clear or blocked transactions',
    },
    {
      variable: '--cd-status-ai-text',
      dark: '#A78BFA (#8B5CF6)',
      light: '#7C3AED',
      role: '9-Agent AI Intelligence',
      whenToUse: 'Agent classifications, OCR inference metrics',
      whenNotToUse: 'Human officer binding legal decisions',
    },
    {
      variable: '--cd-status-ceco-text',
      dark: '#FB7185 (#F43F5E)',
      light: '#E11D48',
      role: 'CECO Personal Criminal Liability (§18/19 AWG)',
      whenToUse: 'Transactions with personal prison/fine exposure',
      whenNotToUse: 'Standard low-risk shipment clearances',
    },
  ];

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--cd-bg-page)] overflow-y-auto">
      {/* Title Header */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[var(--cd-accent-primary)]" />
            <h1 className="text-lg font-bold tracking-tight text-[var(--cd-text-primary)]">
              {lang === 'ar' ? 'دليل نظام التصميم ولغة الواجهات — Control Desk' : 'Control Desk Design System & Visual Specification'}
            </h1>
          </div>
          <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'المعايير المعتمدة للواجهات والرموز اللونية والطباعة وثنائية اللغة العربية/الإنجليزية.'
              : 'Complete token specifications, typographic pairings, component specifications, and regulatory design rationale.'}
          </p>
        </div>

        <div className="text-xs font-mono text-[var(--cd-text-muted)]">
          SYSTEM VERSION 4.2 · WCAG AA COMPLIANT
        </div>
      </div>

      {/* Specification Tabs Navigation */}
      <div className="border-b border-[var(--cd-border-default)] bg-[var(--cd-bg-surface-raised)] px-6 py-2 flex items-center gap-1 overflow-x-auto text-xs font-medium">
        {[
          { id: 'philosophy', labelEn: '1. Philosophy', labelAr: '1. الفلسفة' },
          { id: 'colors', labelEn: '2. Colors & Tokens', labelAr: '2. الألوان والرموز' },
          { id: 'typography', labelEn: '3. Typography', labelAr: '3. الطباعة' },
          { id: 'spacing', labelEn: '4. Spacing & Spatial', labelAr: '4. الأبعاد والمساحات' },
          { id: 'components', labelEn: '5. Components', labelAr: '5. المكونات' },
          { id: 'layouts', labelEn: '6. Layout Templates', labelAr: '6. قوالب الصفحات' },
          { id: 'navigation', labelEn: '7. Navigation Arch', labelAr: '7. هيكلة التنقل' },
          { id: 'bilingual', labelEn: '8. Bilingual EN/AR', labelAr: '8. ثنائية اللغة' },
          { id: 'motion', labelEn: '9. Micro-Interactions', labelAr: '9. الحركة والتفاعل' },
          { id: 'accessibility', labelEn: '10. Accessibility', labelAr: '10. إمكانية الوصول' },
          { id: 'css', labelEn: '11. CSS Guide', labelAr: '11. كود CSS' },
          { id: 'rationale', labelEn: '12. Design Rationale', labelAr: '12. المبررات التصميمية' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3 py-1.5 rounded transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[var(--cd-accent-primary)] text-white font-bold'
                : 'text-[var(--cd-text-secondary)] hover:text-[var(--cd-text-primary)] hover:bg-[var(--cd-bg-surface)]'
            }`}
          >
            {lang === 'ar' ? tab.labelAr : tab.labelEn}
          </button>
        ))}
      </div>

      {/* Main Tab Content Display */}
      <div className="flex-1 p-6 max-w-6xl mx-auto w-full space-y-6">
        
        {/* TAB 1: DESIGN PHILOSOPHY */}
        {activeTab === 'philosophy' && (
          <div className="space-y-6">
            <div className="cd-card p-6 space-y-4">
              <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
                Core Design Philosophy: Calm Authority for High-Stakes Regulatory Liability
              </h2>
              <p className="text-xs text-[var(--cd-text-secondary)] leading-relaxed">
                Control Desk is not a consumer app or playful SaaS. It is a serious regulatory instrument used by compliance officers and executive CECOs under German Foreign Trade Act (§18/19 AWG) and Gulf export regimes. Decisions made here determine whether executives face criminal prosecution, €10M corporate penalties, or 10-year prison sentences. The emotional experience must inspire <strong>TRUST, CLARITY, and CALM CONFIDENCE</strong>—mirroring the gravitas of a Bloomberg Terminal or regulatory ledger.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--cd-text-primary)]">
                    1. Evidence First
                  </div>
                  <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
                    Every assertion, classification, and score must link directly to primary customs evidence (invoices, bills of lading, WORM hashes). No black-box declarations.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--cd-text-primary)]">
                    2. Calm Authority
                  </div>
                  <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
                    Never sensational or alarmist. A sanctions block is delivered with judicial finality, precise statutory citation, and immediate actionable protocol.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--cd-text-primary)]">
                    3. One Primary Decision Per Surface
                  </div>
                  <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
                    Never paralyze the officer with competing primary actions. Every screen possesses a single visual anchor and clear next regulatory step.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--cd-text-primary)]">
                    4. Arabic Native (Not Translated)
                  </div>
                  <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
                    The platform serves the UAE, Saudi Arabia, and Oman. Arabic RTL is architected at the structural layout level with dedicated typography (IBM Plex Arabic), appropriate line heights, and mirrored visual hierarchy.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--cd-text-primary)]">
                    5. Strict Machine vs Human Demarcation
                  </div>
                  <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
                    AI agent inference is visually distinct (Indigo / Violet #8B5CF6) from human officer determinations and legal blocks (Crimson #EF4444). Machines advise; officers decide and sign.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--cd-text-primary)]">
                    6. Zero-Pill & Data-Dense Typography
                  </div>
                  <p className="text-xs text-[var(--cd-text-muted)] leading-relaxed">
                    No candy badge clutter or decorative pills. Metadata breathes as quiet typography with standard separators (`·`), while numbers strictly enforce monospace tabular figures.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: COLOR SYSTEM */}
        {activeTab === 'colors' && (
          <div className="space-y-6">
            <div className="cd-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
                    Semantic Regulatory Color System
                  </h2>
                  <p className="text-xs text-[var(--cd-text-muted)] mt-0.5">
                    Colors are locked to regulatory compliance semantics. WCAG AA compliant contrast on both dark and light modes.
                  </p>
                </div>
                {copiedToken && (
                  <span className="text-xs font-mono text-emerald-400 font-bold">
                    Copied {copiedToken}!
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="cd-table">
                  <thead>
                    <tr>
                      <th>Token Variable</th>
                      <th>Dark Hex</th>
                      <th>Light Hex</th>
                      <th>Semantic Meaning</th>
                      <th>When to Use</th>
                      <th>When NOT to Use</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {colorTokens.map((tok, idx) => (
                      <tr key={idx} className="hover:bg-[var(--cd-bg-surface-raised)]">
                        <td className="font-bold text-[var(--cd-accent-primary)] flex items-center gap-1.5">
                          <button
                            onClick={() => copyToClipboard(`var(${tok.variable})`)}
                            className="text-[var(--cd-text-muted)] hover:text-white"
                            title="Copy variable"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <span>{tok.variable}</span>
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-3.5 h-3.5 rounded border border-white/20 shrink-0"
                              style={{ backgroundColor: tok.dark.split(' ')[0] }}
                            />
                            <span>{tok.dark}</span>
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-3.5 h-3.5 rounded border border-black/20 shrink-0"
                              style={{ backgroundColor: tok.light }}
                            />
                            <span>{tok.light}</span>
                          </div>
                        </td>
                        <td className="font-sans text-[var(--cd-text-primary)] font-medium">
                          {tok.role}
                        </td>
                        <td className="font-sans text-[var(--cd-text-secondary)] text-[11px]">
                          {tok.whenToUse}
                        </td>
                        <td className="font-sans text-[var(--cd-status-blocked-text)] text-[11px]">
                          {tok.whenNotToUse}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: TYPOGRAPHY SYSTEM */}
        {activeTab === 'typography' && (
          <div className="space-y-6">
            <div className="cd-card p-6 space-y-4">
              <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
                Bilingual Type Hierarchy (5 Strict Levels)
              </h2>
              <p className="text-xs text-[var(--cd-text-secondary)] leading-relaxed">
                <strong>English Font:</strong> Plus Jakarta Sans (Crisp architectural clarity, authoritative structure, high legibility in dense tables).<br />
                <strong>Arabic Font:</strong> IBM Plex Sans Arabic (Engineered for digital UI, authentic Gulf typography, perfect optical balance with Plus Jakarta Sans).<br />
                <strong>Monospace Font:</strong> IBM Plex Mono (Tabular numerals, ECCN classification codes, cryptographic hashes).
              </p>

              <div className="space-y-4 pt-4 border-t border-[var(--cd-border-subtle)]">
                {/* Level 1: Display */}
                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-[var(--cd-text-muted)]">
                    <span>DISPLAY (28px / 32px · SemiBold 600 · Tabular Figures)</span>
                    <span>Use: Primary Case Risk Scores, Critical KPIs</span>
                  </div>
                  <div className="text-2xl font-bold font-mono text-emerald-400">
                    Risk Score: 84 / 100 · درجة المخاطر: 84 / 100
                  </div>
                </div>

                {/* Level 2: Heading 1 & 2 */}
                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-[var(--cd-text-muted)]">
                    <span>HEADING 1 (18px / 24px · Bold 700)</span>
                    <span>Use: Page Titles, Major Workspace Headers</span>
                  </div>
                  <div className="text-lg font-bold text-[var(--cd-text-primary)]">
                    Chief Export Control Officer (CECO) Cockpit · مقصورة قيادة مسؤول الرقابة التنفيذي
                  </div>
                </div>

                {/* Level 3: Heading 3 & Body */}
                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-[var(--cd-text-muted)]">
                    <span>BODY (13px / 20px · Regular 400 · Arabic Line Height 1.65)</span>
                    <span>Use: Regulatory notes, agent findings, descriptions</span>
                  </div>
                  <div className="text-xs text-[var(--cd-text-secondary)] leading-relaxed">
                    Automated entity resolution matched consignee against Supplement No. 4 to Part 744 (BIS Entity List). Manual CECO cryptographic sign-off is mandatory under German Foreign Trade Act §18 AWG.
                    <br />
                    تمت مطابقة الكيان آلياً مع ملحق قائمة الكيانات المحظورة. توقيع مسؤول CECO التشفيري إلزامي بموجب المادة 18 من قانون AWG.
                  </div>
                </div>

                {/* Level 4: Label & Code */}
                <div className="p-4 rounded-lg bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-[var(--cd-text-muted)]">
                    <span>MONO & LABEL (11px / 16px · Medium 500 · Monospace Tabular)</span>
                    <span>Use: Case reference numbers, ECCN codes, timestamps</span>
                  </div>
                  <div className="text-xs font-mono text-purple-400 font-bold">
                    ECCN: 6A002.a.1 · REF: CD-DXB-2026-8819 · HASH: sha256:e4b9a1f8872
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: SPACING & SPATIAL */}
        {activeTab === 'spacing' && (
          <div className="space-y-6">
            <div className="cd-card p-6 space-y-4">
              <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
                Spatial Math & Layout Sizing Tokens
              </h2>
              <p className="text-xs text-[var(--cd-text-secondary)] leading-relaxed">
                Base Grid: <strong>4px / 8px scale</strong>. Container outer padding $\ge$ inner child padding (Container standard: 16px–24px).
              </p>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
                <div className="p-3 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs">
                  <div className="text-[10px] font-bold text-[var(--cd-text-muted)]">Sidebar Width</div>
                  <div className="font-mono font-bold text-[var(--cd-text-primary)] mt-1">256px (w-64)</div>
                  <div className="text-[10px] text-[var(--cd-text-muted)]">Collapsed: 64px (w-16)</div>
                </div>

                <div className="p-3 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs">
                  <div className="text-[10px] font-bold text-[var(--cd-text-muted)]">Top Bar Height</div>
                  <div className="font-mono font-bold text-[var(--cd-text-primary)] mt-1">56px (h-14)</div>
                  <div className="text-[10px] text-[var(--cd-text-muted)]">Strict 3-zone contract</div>
                </div>

                <div className="p-3 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs">
                  <div className="text-[10px] font-bold text-[var(--cd-text-muted)]">Card Corner Radius</div>
                  <div className="font-mono font-bold text-[var(--cd-text-primary)] mt-1">8px (radius-lg)</div>
                  <div className="text-[10px] text-[var(--cd-text-muted)]">Inputs/Buttons: 6px</div>
                </div>

                <div className="p-3 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] text-xs">
                  <div className="text-[10px] font-bold text-[var(--cd-text-muted)]">Table Row Height</div>
                  <div className="font-mono font-bold text-[var(--cd-text-primary)] mt-1">40px (compact)</div>
                  <div className="text-[10px] text-[var(--cd-text-muted)]">High data density</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: COMPONENTS */}
        {activeTab === 'components' && (
          <div className="space-y-6">
            <div className="cd-card p-6 space-y-4">
              <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
                Reusable Component Specifications & Live Demonstrations
              </h2>

              {/* Buttons */}
              <div className="space-y-2 pt-2">
                <div className="text-xs font-bold uppercase text-[var(--cd-text-muted)] tracking-wider">
                  Buttons (Strict Max 1 Primary per Viewport)
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button className="cd-btn cd-btn-primary">Primary Action</button>
                  <button className="cd-btn cd-btn-secondary">Secondary Action</button>
                  <button className="cd-btn cd-btn-ghost">Ghost Button</button>
                  <button className="cd-btn cd-btn-destructive">Issue Stop Order</button>
                  <button className="cd-btn cd-btn-ceco">CECO Sign-Off</button>
                  <button disabled className="cd-btn cd-btn-primary">Disabled State</button>
                </div>
              </div>

              {/* Status Badges */}
              <div className="space-y-2 pt-4 border-t border-[var(--cd-border-subtle)]">
                <div className="text-xs font-bold uppercase text-[var(--cd-text-muted)] tracking-wider">
                  Regulatory Status Badges
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="cd-badge cd-badge-approved">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Approved / موافق عليه</span>
                  </span>
                  <span className="cd-badge cd-badge-blocked">
                    <AlertOctagon className="w-3 h-3" />
                    <span>Blocked / محظور</span>
                  </span>
                  <span className="cd-badge cd-badge-pending">
                    <AlertTriangle className="w-3 h-3" />
                    <span>Pending Review / معلّق</span>
                  </span>
                  <span className="cd-badge cd-badge-ai">
                    <Sparkles className="w-3 h-3" />
                    <span>AI Inferred / ذكاء اصطناعي</span>
                  </span>
                  <span className="cd-badge cd-badge-ceco">
                    <ShieldCheck className="w-3 h-3" />
                    <span>CECO Liability / مسؤولية جنائية</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 8: BILINGUAL RULES */}
        {activeTab === 'bilingual' && (
          <div className="space-y-6">
            <div className="cd-card p-6 space-y-4">
              <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
                Bilingual English (LTR) / Arabic (RTL) Architecture Rules
              </h2>
              <ul className="text-xs text-[var(--cd-text-secondary)] space-y-2 leading-relaxed">
                <li>• <strong>Layout Mirroring:</strong> In RTL (`dir="rtl"`), the sidebar moves to the right; tables flow from right to left; action cards align to the left.</li>
                <li>• <strong>What Flips:</strong> Arrows, breadcrumbs, step indicators, chevron icons flip direction.</li>
                <li>• <strong>What NEVER Flips:</strong> Numbers (`14,291`), phone numbers, ECCN codes (`6A002.a.1`), cryptographic hashes (`sha256:...`), and code snippets always remain LTR (`font-mono direction: ltr`).</li>
                <li>• <strong>Typography Adjustments:</strong> Arabic type uses <code>IBM Plex Sans Arabic</code> with font-size +1px and line-height bumped to 1.65 to accommodate natural Arabic glyph descenders.</li>
              </ul>
            </div>
          </div>
        )}

        {/* TAB 11: CSS CODE EXPORT */}
        {activeTab === 'css' && (
          <div className="cd-card p-6 space-y-3 font-mono text-xs">
            <div className="flex justify-between items-center text-white pb-2 border-b border-[var(--cd-border-subtle)]">
              <span className="font-bold">src/index.css — Production Tokens & Classes</span>
              <button
                onClick={() => copyToClipboard(':root { --cd-bg-page: #0A0E17; ... }')}
                className="text-xs text-[var(--cd-accent-primary)] hover:underline flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Full CSS</span>
              </button>
            </div>
            <pre className="text-[11px] text-[var(--cd-text-secondary)] overflow-x-auto p-3 rounded bg-[var(--cd-bg-surface-raised)] border border-[var(--cd-border-default)] max-h-96">
{`:root {
  --cd-bg-page: #0A0E17;
  --cd-bg-surface: #111726;
  --cd-bg-surface-raised: #182033;
  --cd-border-default: #26334D;
  --cd-border-hover: #3B4B6E;
  --cd-text-primary: #F8FAFC;
  --cd-text-secondary: #94A3B8;
  --cd-status-approved-text: #34D399;
  --cd-status-blocked-text: #F87171;
  --cd-status-pending-text: #FBBF24;
  --cd-status-ai-text: #A78BFA;
  --cd-status-ceco-text: #FB7185;
}

[data-theme="light"] {
  --cd-bg-page: #F8FAFC;
  --cd-bg-surface: #FFFFFF;
  --cd-border-default: #CBD5E1;
  --cd-text-primary: #0F172A;
}

[dir="rtl"] {
  font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif;
  line-height: 1.62;
}`}
            </pre>
          </div>
        )}

        {/* TAB 12: DESIGN RATIONALE */}
        {activeTab === 'rationale' && (
          <div className="cd-card p-6 space-y-4 text-xs text-[var(--cd-text-secondary)] leading-relaxed">
            <h2 className="text-base font-bold text-[var(--cd-text-primary)]">
              Executive Design Rationale & Domain Decisions
            </h2>
            <div className="space-y-3">
              <div>
                <strong className="text-[var(--cd-text-primary)]">Why Dark Mode as Default:</strong> Compliance officers monitor dual-use trade manifests and sanctions lists for 8+ hours a day. High-contrast dark obsidian canvas prevents eye fatigue, lowers cognitive stress during high-liability decisions, and reinforces the seriousness of a regulatory operating terminal.
              </div>
              <div>
                <strong className="text-[var(--cd-text-primary)]">Why Three-Column Case Detail:</strong> Officers must view Facts (Shipper/Consignee), Machine Inferences (9 Agents), and Legal Actions (Clearance/Stop Order) simultaneously without switching tabs or losing contextual memory.
              </div>
              <div>
                <strong className="text-[var(--cd-text-primary)]">Why Distinct CECO Criminal Liability Token (#FB7185):</strong> German Foreign Trade Act (§18/19 AWG) holds executives personally accountable for corporate violations. Blending this into an operational amber or red dilute executive awareness; a distinct rose ruby badge immediately flags personal legal exposure.
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
