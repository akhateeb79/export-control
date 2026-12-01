const CREDENTIALS = {
  superAdmin: {
    email: 'compliance.export@gmail.com',
    password: 'Admin@12345',
    role: 'SUPER_ADMIN'
  },
  complianceAdmin: {
    email: 'phase1-ceco@gulftrade.ae',
    password: 'Demo@12345',
    role: 'COMPLIANCE_ADMIN'
  }
};

const TEST_DOCS_PATH = '/mnt/d/export-control/setup';

const TEST_DOCUMENTS = [
  {
    filename: 'DOC1_Commercial_Invoice_Clean.pdf',
    expectedType: 'COMMERCIAL_INVOICE',
    expectedLineItems: 5,
    expectedRisk: 'LOW',
    expectedOutcome: 'APPROVED',
    description: 'Clean commercial invoice - Schneider Electric to Dubai Airports'
  },
  {
    filename: 'DOC2_PackingList_BillOfLading.pdf',
    expectedType: 'PACKING_LIST',
    expectedLineItems: 5,
    expectedRisk: 'MODERATE',
    expectedOutcome: 'PENDING',
    description: 'Packing list + Bill of Lading - Siemens to Saudi Aramco'
  },
  {
    filename: 'DOC3_EndUserCertificate_HighRisk.pdf',
    expectedType: 'END_USER_CERTIFICATE',
    expectedLineItems: 3,
    expectedRisk: 'HIGH',
    expectedOutcome: 'CECO_REVIEW',
    description: 'EUC with controlled laser systems - ECCN 6A005'
  },
  {
    filename: 'DOC4_PurchaseOrder_Bilingual.pdf',
    expectedType: 'PURCHASE_ORDER',
    expectedLineItems: 5,
    expectedRisk: 'MODERATE',
    expectedOutcome: 'PENDING',
    description: 'Bilingual Arabic/English PO - Oman Oil Company'
  }
];

module.exports = { CREDENTIALS, TEST_DOCS_PATH, TEST_DOCUMENTS };
