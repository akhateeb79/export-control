export type UserRole = 
  | 'COMPLIANCE_OFFICER' 
  | 'COMPLIANCE_ADMIN' // CECO
  | 'COMPLIANCE_VIEWER' 
  | 'SUPER_ADMIN';

export type Language = 'en' | 'ar';
export type ThemeMode = 'dark' | 'light';

export type ScreenId = 
  | 'login'
  | 'officer-dashboard'
  | 'ceco-dashboard'
  | 'case-detail'
  | 'live-monitor'
  | 'bafa-icp'
  | 'intake-step1'
  | 'intake-step2'
  | 'case-register'
  | 'super-admin'
  | 'design-system';

export type ComplianceStatus = 'APPROVED' | 'BLOCKED' | 'PENDING' | 'SCREENING';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface AgentExecution {
  id: number;
  key: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  status: 'completed' | 'running' | 'failed' | 'pending';
  latencyMs: number;
  confidenceScore: number; // 0-100
  summaryEn: string;
  summaryAr: string;
  findings: string[];
}

export interface CaseParty {
  role: 'Exporter' | 'Consignee' | 'End-User' | 'Freight Forwarder';
  roleAr: string;
  name: string;
  address: string;
  country: string;
  screeningMatch: 'CLEAR' | 'WATCHLIST_HIT' | 'BLOCKED_ENTITY';
  screeningDetails?: string;
}

export interface LineItem {
  id: string;
  description: string;
  descriptionAr: string;
  eccn: string;
  eccnConfidence: number;
  hsCode: string;
  quantity: number;
  unit: string;
  valueUsd: number;
  dualUseCategory: string;
}

export interface ShipmentCase {
  id: string;
  referenceNo: string;
  originPort: string;
  destinationPort: string;
  destinationCountry: string;
  submissionDate: string;
  status: ComplianceStatus;
  riskScore: number; // 0-100
  riskLevel: RiskLevel;
  cecoPersonalLiabilityFlag: boolean;
  parties: CaseParty[];
  lineItems: LineItem[];
  agents: AgentExecution[];
  documents: {
    type: 'commercial_invoice' | 'packing_list' | 'bill_of_lading' | 'end_user_cert';
    fileName: string;
    verified: boolean;
    confidence: number;
  }[];
  regulatoryNotes: string;
  bafaCriteriaLinked: number[]; // e.g. [1, 3, 5]
}

export interface BafaCriterion {
  id: number;
  number: string;
  titleEn: string;
  titleAr: string;
  score: number; // 0-100
  status: 'Compliant' | 'Action Required' | 'Critical Gap';
  gapEn: string;
  gapAr: string;
  remedyActionEn: string;
  remedyActionAr: string;
  cecoExposureEn: string;
  cecoExposureAr: string;
  weight: number;
}
