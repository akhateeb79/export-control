import { Language } from './types';

export const i18n = {
  en: {
    brand: 'Control Desk',
    tagline: 'Export Control & Trade Compliance Operating System',
    
    // Core actions & statuses
    dashboard: 'Dashboard',
    cases: 'Cases',
    createCase: 'Create Case',
    riskScore: 'Risk Score',
    approved: 'Approved',
    blocked: 'Blocked',
    pending: 'Pending',
    screening: 'Screening',
    bafaIcpProgramme: 'BAFA ICP Programme',
    signIn: 'Sign In',
    search: 'Search',
    settings: 'Settings',
    signOut: 'Sign Out',
    reports: 'Reports',
    parties: 'Parties',
    intelligence: 'Intelligence',
    documentLibrary: 'Document Library',
    complianceRegister: 'Compliance Register',
    actionCentre: 'Action Centre',

    // Role names
    roles: {
      COMPLIANCE_OFFICER: 'Compliance Officer',
      COMPLIANCE_ADMIN: 'Chief Export Control Officer (CECO)',
      COMPLIANCE_VIEWER: 'Executive Viewer',
      SUPER_ADMIN: 'Platform Super Admin',
    },

    // Navigation groups
    navGroups: {
      dailyOperations: 'Daily Operations',
      screeningIntelligence: 'Screening & Intelligence',
      icpGovernance: 'ICP Governance & Audit',
      executiveOversight: 'Executive Oversight',
      systemAdministration: 'System Administration',
      analyticsAudit: 'Analytics & Audit',
    },

    // Agent Names
    agents: {
      1: { name: 'Document Intelligence', desc: 'Extracts and reconciles customs manifests, commercial invoices, and bills of lading.' },
      2: { name: 'Sanctions Screening', desc: 'Automated entity resolution against BIS Denied Persons, OFAC SDN, and EU Consolidated lists.' },
      3: { name: 'Product Classification', desc: 'Determines dual-use ECCN parameters and technical specifications.' },
      4: { name: 'End-User Assessment', desc: 'Evaluates buyer ownership structure, corporate track record, and military entanglement.' },
      5: { name: 'End-Use Assessment', desc: 'Evaluates declared vs probable application against proliferation vectors.' },
      6: { name: 'Risk Scoring Matrix', desc: 'Computes multi-dimensional risk index (0–100) and regulatory exposure band.' },
      7: { name: 'Licence Determination', desc: 'Determines general authorisation eligibility vs individual export permit mandate.' },
      8: { name: 'Immutable Audit Trail', desc: 'Cryptographically records all decisions and officer attestations.' },
      9: { name: 'Executive Intelligence', desc: 'Generates CECO executive exposure briefs and statutory disclosure filings.' },
    },

    // BAFA Criteria
    bafaCriteria: [
      { id: 1, title: 'Management Commitment & Policy', arabic: 'التزام الإدارة العليا والسياسة العامة' },
      { id: 2, title: 'Compliance Organisation & Staffing', arabic: 'الهيكل التنظيمي للامتثال والكوادر' },
      { id: 3, title: 'Training & Knowledge Management', arabic: 'التدريب وإدارة المعرفة الفنية' },
      { id: 4, title: 'Transaction Screening & Classification', arabic: 'فحص المعاملات والتصنيف الفني للبضائع' },
      { id: 5, title: 'Performance Review & Monitoring', arabic: 'مراجعة الأداء والرقابة التشغيلية' },
      { id: 6, title: 'Record Keeping & Documentation', arabic: 'حفظ السجلات والأرشفة القانونية' },
      { id: 7, title: 'Physical & Information Security', arabic: 'الأمن المادي وأمن نظم المعلومات' },
      { id: 8, title: 'Reporting & Corrective Actions', arabic: 'الإبلاغ الداخلي والإجراءات التصحيحية' },
      { id: 9, title: 'Third-Party Due Diligence', arabic: 'العناية الواجبة للأطراف الخارجية' },
    ],

    // CECO Personal Liability Alert
    cecoLiabilityAlert: 'PERSONAL CRIMINAL LIABILITY TRIGGER (§18/19 German Foreign Trade Act AWG): You are personally liable for this determination. Violations incur up to 10 years imprisonment and €10M corporate fines.',
    cecoLiabilityBanner: 'Active CECO Governance Threshold: 3 high-exposure transactions mandate your personal immutable cryptographic signature.',

    // Common labels
    reference: 'Case Ref',
    eccn: 'ECCN Classification',
    hsCode: 'HS Code',
    origin: 'Port of Origin',
    destination: 'Destination',
    consignee: 'Consignee',
    riskLevel: 'Risk Level',
    confidence: 'Confidence',
    findings: 'Findings',
    documents: 'Documents',
    lineItems: 'Line Items',
    auditTrail: 'Audit Trail',
    actions: 'Actions',
    decision: 'Official Determination',
    signDecision: 'Sign & Issue Clearance',
    blockShipment: 'Issue Formal Stop Order',
    escalateCeco: 'Escalate to CECO',
    viewDetails: 'View Case',
    exportReport: 'Export Official Dossier',
    refreshData: 'Refresh Watchlists',
    switchRole: 'Switch Role View',
  },

  ar: {
    brand: 'Control Desk',
    tagline: 'نظام تشغيل الرقابة على الصادرات والامتثال التجاري',

    // Core actions & statuses
    dashboard: 'لوحة التحكم',
    cases: 'الحالات',
    createCase: 'إنشاء حالة',
    riskScore: 'درجة المخاطر',
    approved: 'موافق عليه',
    blocked: 'محظور',
    pending: 'معلّق',
    screening: 'قيد الفحص',
    bafaIcpProgramme: 'برنامج BAFA ICP',
    signIn: 'تسجيل الدخول',
    search: 'بحث',
    settings: 'الإعدادات',
    signOut: 'تسجيل الخروج',
    reports: 'التقارير',
    parties: 'الأطراف',
    intelligence: 'الذكاء الاصطناعي',
    documentLibrary: 'مكتبة المستندات',
    complianceRegister: 'سجل الامتثال',
    actionCentre: 'مركز الإجراءات',

    // Role names
    roles: {
      COMPLIANCE_OFFICER: 'مسؤول الامتثال',
      COMPLIANCE_ADMIN: 'مسؤول الرقابة على الصادرات التنفيذي (CECO)',
      COMPLIANCE_VIEWER: 'مراقب تنفيذي',
      SUPER_ADMIN: 'مدير عام المنصة',
    },

    // Navigation groups
    navGroups: {
      dailyOperations: 'العمليات اليومية',
      screeningIntelligence: 'الفحص والذكاء الاصطناعي',
      icpGovernance: 'حوكمة ICP والتدقيق',
      executiveOversight: 'الرقابة التنفيذية',
      systemAdministration: 'إدارة النظام',
      analyticsAudit: 'التحليلات والتدقيق',
    },

    // Agent Names
    agents: {
      1: { name: 'استخبارات المستندات', desc: 'استخراج ومطابقة بيانات الفواتير التجارية وقوائم التعبئة وبوالص الشحن.' },
      2: { name: 'فحص قوائم العقوبات', desc: 'مطابقة الكيانات آلياً مع قوائم BIS وقوائم OFAC وقوائم العقوبات الأوروبية.' },
      3: { name: 'التصنيف الفني للمنتجات', desc: 'تحديد رمز ECCN ومعايير السلع ذات الاستخدام المزدوج.' },
      4: { name: 'تقييم المستخدم النهائي', desc: 'تحليل هيكل ملكية المشتري وسجله التجاري واحتمالية الارتباط العسكري.' },
      5: { name: 'تقييم الاستخدام النهائي', desc: 'مقارنة الغرض المعلن بالاستخدام المحتمل في مجالات محظورة.' },
      6: { name: 'مصفوفة تقييم المخاطر', desc: 'احتساب مؤشر المخاطر الشامل (0–100) وتحديد نطاق الحظر القانوني.' },
      7: { name: 'تحديد متطلبات الترخيص', desc: 'فحص الأهلية للتصاريح العامة مقابل ضرورة استخراج ترخيص تصدير فردي.' },
      8: { name: 'سجل التدقيق غير القابل للتعديل', desc: 'تسجيل كافة القرارات وتوقيعات الضباط إلكترونياً وبشكل مشفر.' },
      9: { name: 'الذكاء الاصطناعي للامتثال', desc: 'إعداد ملخصات المخاطر التنفيذية وإيداعات الإفصاح النظامية للـ CECO.' },
    },

    // BAFA Criteria
    bafaCriteria: [
      { id: 1, title: 'التزام الإدارة العليا والسياسة العامة', arabic: 'التزام الإدارة العليا والسياسة العامة' },
      { id: 2, title: 'الهيكل التنظيمي للامتثال والكوادر', arabic: 'الهيكل التنظيمي للامتثال والكوادر' },
      { id: 3, title: 'التدريب وإدارة المعرفة الفنية', arabic: 'التدريب وإدارة المعرفة الفنية' },
      { id: 4, title: 'فحص المعاملات والتصنيف الفني للبضائع', arabic: 'فحص المعاملات والتصنيف الفني للبضائع' },
      { id: 5, title: 'مراجعة الأداء والرقابة التشغيلية', arabic: 'مراجعة الأداء والرقابة التشغيلية' },
      { id: 6, title: 'حفظ السجلات والأرشفة القانونية', arabic: 'حفظ السجلات والأرشفة القانونية' },
      { id: 7, title: 'الأمن المادي وأمن نظم المعلومات', arabic: 'الأمن المادي وأمن نظم المعلومات' },
      { id: 8, title: 'الإبلاغ الداخلي والإجراءات التصحيحية', arabic: 'الإبلاغ الداخلي والإجراءات التصحيحية' },
      { id: 9, title: 'العناية الواجبة للأطراف الخارجية', arabic: 'العناية الواجبة للأطراف الخارجية' },
    ],

    // CECO Personal Liability Alert
    cecoLiabilityAlert: 'تنبيه المسؤولية الجنائية الشخصية (المادتان 18/19 من قانون التجارة الخارجية الألماني AWG): أنت مسؤول شخصياً وجنائياً عن هذا القرار. تصل العقوبات إلى 10 سنوات سجناً وغرامات تصل إلى 10 ملايين يورو.',
    cecoLiabilityBanner: 'حد حوكمة CECO النشط: 3 معاملات عالية الحساسية تتطلب توقيعك التشفيري غير القابل للإلغاء.',

    // Common labels
    reference: 'رقم الحالة',
    eccn: 'تصنيف ECCN',
    hsCode: 'رمز النظام المنسق HS',
    origin: 'ميناء المنشأ',
    destination: 'وجهة الشحن',
    consignee: 'المستلم النهائي',
    riskLevel: 'مستوى المخاطر',
    confidence: 'درجة الدقة',
    findings: 'النتائج والملاحظات',
    documents: 'المستندات',
    lineItems: 'بنود الشحنة',
    auditTrail: 'سجل التدقيق',
    actions: 'الإجراءات',
    decision: 'القرار الرسمي',
    signDecision: 'التوقيع ومنح الإفراج الجمركي',
    blockShipment: 'إصدار أمر حظر تصدير فوري',
    escalateCeco: 'إحالة إلى مسؤول CECO التنفيذي',
    viewDetails: 'عرض تفاصيل الحالة',
    exportReport: 'تصدير الملف الرسمي',
    refreshData: 'تحديث قوائم الحظر',
    switchRole: 'تبديل دور المستخدم',
  },
};

export const getT = (lang: Language) => i18n[lang];
