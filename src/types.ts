export const BILL_CATEGORIES = [
  'Room Charges',
  'ICU Charges',
  'Doctor Consultation Fees',
  'Medicines and Injections',
  'Laboratory Tests',
  'Radiology (X-ray, MRI, CT scan)',
  'Surgery and Operation Theatre Charges',
  'Nursing Charges',
  'Medical Consumables',
  'Procedures',
  'Taxes and Additional Charges',
] as const;

export type BillCategory = (typeof BILL_CATEGORIES)[number];

export type MissingFieldType =
  | 'quantity'
  | 'unitPrice'
  | 'unclearDescription'
  | 'incompleteEntry'
  | 'billingDate';

export interface BillLineItem {
  id: string;
  originalTerminology: string;
  simpleEnglishExplanation: string;
  category: BillCategory;
  quantity: number | null;
  unitPrice: number | null;
  totalPrice: number;
  reasonForCharge: string;
  billingDate?: string | null;
  pageNumber?: number | null;
  missingFields: MissingFieldType[];
}

export type AnomalyIssueType =
  | 'duplicate_charge'
  | 'repeated_medicine'
  | 'quantity_math_error'
  | 'subtotal_mismatch'
  | 'tax_mismatch'
  | 'unusually_high'
  | 'renamed_duplicate'
  | 'outside_admission_period'
  | 'missing_description'
  | 'unit_price_variance'
  | 'missing_info';

export interface BillingAnomaly {
  id: string;
  suspiciousEntry: string;
  issueType: AnomalyIssueType;
  reasonFlagged: string;
  amountInvolved: number;
  simpleExplanation: string;
  recommendation: string;
  severity: 'high' | 'medium' | 'low';
  source: 'math_check' | 'ai_audit';
}

export type ReferenceSourceName =
  | 'NPPA Ceiling Price List'
  | 'CGHS Package Rates'
  | 'PM-JAY Package Rates'
  | 'Government Hospital Rate List'
  | 'Verified Pharmacy MRP Reference';

export interface PriceComparisonItem {
  itemName: string;
  category: BillCategory;
  hospitalChargedPrice: number;
  referenceRangeMin: number;
  referenceRangeMax: number;
  referenceSource: ReferenceSourceName | string;
  referenceDate: string;
  varianceStatus: 'within_range' | 'above_reference' | 'significantly_above' | 'below_reference';
  notes: string;
}

export type MedicalTermCategory =
  | 'Abbreviation'
  | 'Laboratory Test'
  | 'Surgery'
  | 'Medicine'
  | 'Diagnostic Procedure'
  | 'Billing Term';

export interface MedicalTermEntry {
  term: string;
  fullForm?: string;
  category: MedicalTermCategory;
  simpleExplanation: string;
  whyOnBill: string;
}

export interface TransparencyScore {
  overallScore: number;
  breakdown: {
    clearDescriptions: number; // out of 20
    availableQuantities: number; // out of 20
    unitPricesPresent: number; // out of 20
    supportingMetadata: number; // out of 20
    calculationAccuracy: number; // out of 20
  };
  summary: string;
  improvementNotes: string[];
}

export interface BillMetadata {
  patientName: string;
  patientId: string;
  hospitalName: string;
  hospitalCity: string;
  admissionDate: string;
  dischargeDate: string;
  invoiceNumber: string;
  doctorDetails: string;
  currency: string;
  statedSubtotal: number | null;
  statedTaxes: number | null;
  statedDiscount: number | null;
  statedTotal: number;
}

export interface InsuranceLineDecision {
  itemName: string;
  category: BillCategory;
  amount: number;
  coverageStatus: 'Likely Covered' | 'Partial / Capped' | 'Likely Excluded';
  reason: string;
}

export interface InsuranceAnalysisResult {
  insurerName: string;
  planName: string;
  sumInsured: number;
  roomRentLimitPerDay: number | null;
  coPayPercentage: number;
  deductibleAmount: number;
  coveredTotalEstimate: number;
  nonCoveredTotalEstimate: number;
  proportionateDeductionWarning: string | null;
  estimatedInsurerPayable: number;
  estimatedPatientPayment: number;
  explanation: string;
  lineDecisions: InsuranceLineDecision[];
  requiredDocuments: string[];
  disclaimer: string;
  analyzedAt: string;
}

export interface AnalyzedBill {
  id: string;
  createdAt: string;
  sourceFileNames: string[];
  pageCount: number;
  savedToAccount?: boolean;
  metadata: BillMetadata;
  lineItems: BillLineItem[];
  categoryTotals: Record<BillCategory, number>;
  calculatedLineItemsTotal: number;
  anomalies: BillingAnomaly[];
  priceComparisons: PriceComparisonItem[];
  extractedTerms: MedicalTermEntry[];
  transparencyScore: TransparencyScore;
  plainSummary: string;
  insuranceAnalysis?: InsuranceAnalysisResult | null;
  queryLetter?: string | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  consentSaveHistory: boolean;
  maskPatientIdInExports: boolean;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export type BillWorkspaceTab =
  | 'breakdown'
  | 'errors'
  | 'prices'
  | 'insurance'
  | 'report';

export type AppPage =
  | 'home'
  | 'dashboard'
  | 'upload'
  | 'review'
  | 'dictionary'
  | 'assistant'
  | 'profile';
