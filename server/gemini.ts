import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'node:crypto';
import { BILL_CATEGORIES } from '../src/types.ts';
import type {
  AnalyzedBill,
  BillCategory,
  BillLineItem,
  BillMetadata,
  BillingAnomaly,
  ChatMessage,
  InsuranceAnalysisResult,
  MedicalTermEntry,
  MissingFieldType,
  PriceComparisonItem,
} from '../src/types.ts';
import { computeCategoryTotals, runDeterministicBillingChecks } from './analysisUtils.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface UploadedDocPart {
  name: string;
  mimeType: string;
  base64: string;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('500') ||
    msg.includes('INTERNAL') ||
    msg.includes('fetch failed')
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function callWithRetry<T>(
  primaryFn: (model: string) => Promise<T>,
  allowLiteFallback = true
): Promise<T> {
  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', delayMs: 0 },
    { model: 'gemini-4-hydrogen', delayMs: 900 },
    ...(allowLiteFallback
      ? [{ model: 'gemini-3.1-flash-lite', delayMs: 1200 }]
      : [{ model: 'gemini-4-hydrogen', delayMs: 1600 }]),
  ];

  let lastError: unknown;
  for (const step of attempts) {
    if (step.delayMs > 0) await sleep(step.delayMs);
    try {
      return await primaryFn(step.model);
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

function stripMarkdownSymbols(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[*•]\s+/gm, '- ')
    .replace(/(^|\s)\*([^*\n]+)\*(\s|$)/g, '$1$2$3')
    .replace(/^---+\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeCurrency(raw: string | null | undefined, hospitalContext = ''): string {
  const val = (raw || '').trim().toUpperCase();
  if (val === '₹' || val === 'RS' || val === 'RS.' || val === 'INR' || val.includes('RUPEE')) {
    return 'INR';
  }
  if (val === '$' || val === 'US$' || val === 'USD' || val.includes('DOLLAR')) {
    return 'USD';
  }
  if (val === '€' || val === 'EUR' || val.includes('EURO')) {
    return 'EUR';
  }
  if (val === '£' || val === 'GBP' || val.includes('POUND')) {
    return 'GBP';
  }
  if (val === 'AED' || val === 'DHS' || val.includes('DIRHAM')) {
    return 'AED';
  }
  if (/^[A-Z]{3}$/.test(val)) {
    return val;
  }
  const lowerCtx = hospitalContext.toLowerCase();
  if (
    lowerCtx.includes('india') ||
    lowerCtx.includes('bengaluru') ||
    lowerCtx.includes('mumbai') ||
    lowerCtx.includes('delhi') ||
    lowerCtx.includes('apollo') ||
    lowerCtx.includes('fortis') ||
    lowerCtx.includes('manipal') ||
    lowerCtx.includes('max')
  ) {
    return 'INR';
  }
  return 'INR';
}

function normalizeCategory(raw: string): BillCategory {
  const found = BILL_CATEGORIES.find(
    (c) => c.toLowerCase() === (raw || '').trim().toLowerCase()
  );
  if (found) return found;
  const lower = (raw || '').toLowerCase();
  if (lower.includes('icu') || lower.includes('critical')) return 'ICU Charges';
  if (lower.includes('room') || lower.includes('ward') || lower.includes('bed')) return 'Room Charges';
  if (
    lower.includes('doctor') ||
    lower.includes('consult') ||
    lower.includes('surgeon') ||
    lower.includes('visit')
  ) {
    return 'Doctor Consultation Fees';
  }
  if (lower.includes('med') || lower.includes('pharm') || lower.includes('inj') || lower.includes('drug')) {
    return 'Medicines and Injections';
  }
  if (lower.includes('lab') || lower.includes('path') || lower.includes('blood')) return 'Laboratory Tests';
  if (
    lower.includes('rad') ||
    lower.includes('x-ray') ||
    lower.includes('mri') ||
    lower.includes('ct') ||
    lower.includes('scan') ||
    lower.includes('usg')
  ) {
    return 'Radiology (X-ray, MRI, CT scan)';
  }
  if (lower.includes('surg') || lower.includes('ot') || lower.includes('operation') || lower.includes('theatre')) {
    return 'Surgery and Operation Theatre Charges';
  }
  if (lower.includes('nurs')) return 'Nursing Charges';
  if (lower.includes('consum') || lower.includes('dispos')) return 'Medical Consumables';
  if (lower.includes('tax') || lower.includes('gst') || lower.includes('surcharge') || lower.includes('admin')) {
    return 'Taxes and Additional Charges';
  }
  return 'Procedures';
}

export async function analyzeHospitalBillWithGemini(params: {
  files?: UploadedDocPart[];
  rawText?: string;
}): Promise<AnalyzedBill> {
  const ai = getAiClient();

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  const sourceFileNames: string[] = [];

  if (params.files && params.files.length > 0) {
    for (const f of params.files) {
      sourceFileNames.push(f.name);
      parts.push({
        inlineData: {
          mimeType: f.mimeType,
          data: f.base64,
        },
      });
    }
  }

  if (params.rawText && params.rawText.trim()) {
    if (sourceFileNames.length === 0) sourceFileNames.push('Hospital_Bill_Text.txt');
    parts.push({
      text: `Hospital bill document text:\n\n${params.rawText.trim()}`,
    });
  }

  const promptText = `You are a medical billing clarity specialist.
Perform OCR and structured extraction across ALL provided hospital bill pages combined into one unified analysis.

Requirements:
1. Extract patient name, patient ID, hospital name, city, admission date, discharge date, invoice number, doctor details, currency, stated subtotal, stated taxes, stated discount, and stated grand total.
   - IMPORTANT FOR CURRENCY: Return an ISO 4217 3-letter code matching the bill (e.g. "INR" for ₹ / Rs. / Rupees / Indian bills, "USD" for $, "EUR" for €, "GBP" for £). Default to "INR" if the bill shows ₹, Rs, or an Indian hospital without an explicit foreign currency.
2. Extract EVERY itemized charge line across all pages. Classify each strictly into one of these 11 categories:
   - "Room Charges"
   - "ICU Charges"
   - "Doctor Consultation Fees"
   - "Medicines and Injections"
   - "Laboratory Tests"
   - "Radiology (X-ray, MRI, CT scan)"
   - "Surgery and Operation Theatre Charges"
   - "Nursing Charges"
   - "Medical Consumables"
   - "Procedures"
   - "Taxes and Additional Charges"
3. Keep all explanations short, plain-English, and free of markdown symbols (#, *, **).
4. Detect potential discrepancies neutrally for verification (duplicates, repeated medicines, rate/math issues, missing info).
5. Provide Indian reference price comparisons (NPPA, CGHS, PM-JAY, Government Hospital Rate List) in the SAME currency as the bill.
6. Extract up to 10 key medical/billing terms from the bill with brief plain-English definitions.
7. Write plainSummary in 2 to 3 short, plain sentences with no markdown symbols.`;

  parts.push({ text: promptText });

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        systemInstruction:
          'You are ClearMed, an accurate healthcare billing clarity analyzer. Output plain text without markdown formatting (# or *). Match the exact currency on the bill as an ISO code (INR, USD, etc.).',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            metadata: {
              type: Type.OBJECT,
              properties: {
                patientName: { type: Type.STRING },
                patientId: { type: Type.STRING },
                hospitalName: { type: Type.STRING },
                hospitalCity: { type: Type.STRING },
                admissionDate: { type: Type.STRING },
                dischargeDate: { type: Type.STRING },
                invoiceNumber: { type: Type.STRING },
                doctorDetails: { type: Type.STRING },
                currency: { type: Type.STRING },
                statedSubtotal: { type: Type.NUMBER, nullable: true },
                statedTaxes: { type: Type.NUMBER, nullable: true },
                statedDiscount: { type: Type.NUMBER, nullable: true },
                statedTotal: { type: Type.NUMBER },
              },
              required: ['patientName', 'hospitalName', 'statedTotal', 'currency'],
            },
            lineItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  originalTerminology: { type: Type.STRING },
                  simpleEnglishExplanation: { type: Type.STRING },
                  category: { type: Type.STRING },
                  quantity: { type: Type.NUMBER, nullable: true },
                  unitPrice: { type: Type.NUMBER, nullable: true },
                  totalPrice: { type: Type.NUMBER },
                  reasonForCharge: { type: Type.STRING },
                  billingDate: { type: Type.STRING, nullable: true },
                  pageNumber: { type: Type.INTEGER, nullable: true },
                  missingFields: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  'originalTerminology',
                  'simpleEnglishExplanation',
                  'category',
                  'totalPrice',
                  'reasonForCharge',
                ],
              },
            },
            aiAnomalies: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  suspiciousEntry: { type: Type.STRING },
                  issueType: { type: Type.STRING },
                  reasonFlagged: { type: Type.STRING },
                  amountInvolved: { type: Type.NUMBER },
                  simpleExplanation: { type: Type.STRING },
                  recommendation: { type: Type.STRING },
                  severity: { type: Type.STRING },
                },
                required: [
                  'suspiciousEntry',
                  'issueType',
                  'reasonFlagged',
                  'amountInvolved',
                  'simpleExplanation',
                  'recommendation',
                  'severity',
                ],
              },
            },
            priceComparisons: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  itemName: { type: Type.STRING },
                  category: { type: Type.STRING },
                  hospitalChargedPrice: { type: Type.NUMBER },
                  referenceRangeMin: { type: Type.NUMBER },
                  referenceRangeMax: { type: Type.NUMBER },
                  referenceSource: { type: Type.STRING },
                  referenceDate: { type: Type.STRING },
                  varianceStatus: { type: Type.STRING },
                  notes: { type: Type.STRING },
                },
                required: [
                  'itemName',
                  'category',
                  'hospitalChargedPrice',
                  'referenceRangeMin',
                  'referenceRangeMax',
                  'referenceSource',
                  'referenceDate',
                  'varianceStatus',
                  'notes',
                ],
              },
            },
            extractedTerms: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  term: { type: Type.STRING },
                  fullForm: { type: Type.STRING },
                  category: { type: Type.STRING },
                  simpleExplanation: { type: Type.STRING },
                  whyOnBill: { type: Type.STRING },
                },
                required: ['term', 'category', 'simpleExplanation', 'whyOnBill'],
              },
            },
            plainSummary: { type: Type.STRING },
          },
          required: [
            'metadata',
            'lineItems',
            'aiAnomalies',
            'priceComparisons',
            'extractedTerms',
            'plainSummary',
          ],
        },
      },
    })
  );

  const rawJson = response.text?.trim();
  if (!rawJson) {
    throw new Error('Model returned an empty extraction response.');
  }

  const parsed = JSON.parse(rawJson) as {
    metadata: BillMetadata;
    lineItems: Array<{
      originalTerminology: string;
      simpleEnglishExplanation: string;
      category: string;
      quantity: number | null;
      unitPrice: number | null;
      totalPrice: number;
      reasonForCharge: string;
      billingDate?: string | null;
      pageNumber?: number | null;
      missingFields?: string[];
    }>;
    aiAnomalies: Array<{
      suspiciousEntry: string;
      issueType: string;
      reasonFlagged: string;
      amountInvolved: number;
      simpleExplanation: string;
      recommendation: string;
      severity: string;
    }>;
    priceComparisons: Array<{
      itemName: string;
      category: string;
      hospitalChargedPrice: number;
      referenceRangeMin: number;
      referenceRangeMax: number;
      referenceSource: string;
      referenceDate: string;
      varianceStatus: string;
      notes: string;
    }>;
    extractedTerms: MedicalTermEntry[];
    plainSummary: string;
  };

  const validMissing: MissingFieldType[] = [
    'quantity',
    'unitPrice',
    'unclearDescription',
    'incompleteEntry',
    'billingDate',
  ];

  const normalizedLineItems: BillLineItem[] = (parsed.lineItems || []).map((item, idx) => {
    const missingSet = new Set<MissingFieldType>();
    for (const mf of item.missingFields || []) {
      if (validMissing.includes(mf as MissingFieldType)) {
        missingSet.add(mf as MissingFieldType);
      }
    }
    if (item.quantity === null || item.quantity === undefined) missingSet.add('quantity');
    if (item.unitPrice === null || item.unitPrice === undefined) missingSet.add('unitPrice');
    if (!item.originalTerminology || item.originalTerminology.trim().length < 4) {
      missingSet.add('unclearDescription');
    }

    return {
      id: `item-${idx + 1}`,
      originalTerminology: item.originalTerminology || 'Unspecified Entry',
      simpleEnglishExplanation: stripMarkdownSymbols(
        item.simpleEnglishExplanation || 'Hospital service charge.'
      ),
      category: normalizeCategory(item.category),
      quantity: typeof item.quantity === 'number' ? item.quantity : null,
      unitPrice: typeof item.unitPrice === 'number' ? item.unitPrice : null,
      totalPrice: Number(item.totalPrice) || 0,
      reasonForCharge: stripMarkdownSymbols(
        item.reasonForCharge || 'Part of inpatient/clinical care.'
      ),
      billingDate: item.billingDate || null,
      pageNumber: item.pageNumber ?? 1,
      missingFields: Array.from(missingSet),
    };
  });

  const normalizedCurrency = normalizeCurrency(
    parsed.metadata?.currency,
    `${parsed.metadata?.hospitalName || ''} ${parsed.metadata?.hospitalCity || ''}`
  );

  const normalizedMetadata: BillMetadata = {
    patientName: parsed.metadata?.patientName || 'Not specified',
    patientId: parsed.metadata?.patientId || 'Not specified',
    hospitalName: parsed.metadata?.hospitalName || 'Not specified',
    hospitalCity: parsed.metadata?.hospitalCity || 'Not specified',
    admissionDate: parsed.metadata?.admissionDate || '',
    dischargeDate: parsed.metadata?.dischargeDate || '',
    invoiceNumber: parsed.metadata?.invoiceNumber || 'Not specified',
    doctorDetails: parsed.metadata?.doctorDetails || 'Not specified',
    currency: normalizedCurrency,
    statedSubtotal:
      typeof parsed.metadata?.statedSubtotal === 'number' ? parsed.metadata.statedSubtotal : null,
    statedTaxes:
      typeof parsed.metadata?.statedTaxes === 'number' ? parsed.metadata.statedTaxes : null,
    statedDiscount:
      typeof parsed.metadata?.statedDiscount === 'number' ? parsed.metadata.statedDiscount : null,
    statedTotal: Number(parsed.metadata?.statedTotal) || 0,
  };

  const normalizedAiAnomalies: BillingAnomaly[] = (parsed.aiAnomalies || []).map((a, idx) => ({
    id: `ai-${idx + 1}`,
    suspiciousEntry: a.suspiciousEntry,
    issueType: (a.issueType as BillingAnomaly['issueType']) || 'unusually_high',
    reasonFlagged: stripMarkdownSymbols(a.reasonFlagged),
    amountInvolved: Number(a.amountInvolved) || 0,
    simpleExplanation: stripMarkdownSymbols(a.simpleExplanation),
    recommendation: stripMarkdownSymbols(a.recommendation),
    severity: a.severity === 'high' || a.severity === 'low' ? a.severity : 'medium',
    source: 'ai_audit',
  }));

  const { anomalies, calculatedLineItemsTotal, transparencyScore } =
    runDeterministicBillingChecks(normalizedMetadata, normalizedLineItems, normalizedAiAnomalies);

  const categoryTotals = computeCategoryTotals(normalizedLineItems);

  const priceComparisons: PriceComparisonItem[] = (parsed.priceComparisons || []).map((p) => ({
    itemName: p.itemName,
    category: normalizeCategory(p.category),
    hospitalChargedPrice: Number(p.hospitalChargedPrice) || 0,
    referenceRangeMin: Number(p.referenceRangeMin) || 0,
    referenceRangeMax: Number(p.referenceRangeMax) || 0,
    referenceSource: p.referenceSource,
    referenceDate: p.referenceDate,
    varianceStatus:
      p.varianceStatus === 'within_range' ||
      p.varianceStatus === 'above_reference' ||
      p.varianceStatus === 'significantly_above' ||
      p.varianceStatus === 'below_reference'
        ? p.varianceStatus
        : 'within_range',
    notes: stripMarkdownSymbols(p.notes),
  }));

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    sourceFileNames,
    pageCount: Math.max(
      params.files?.length || 1,
      ...normalizedLineItems.map((i) => i.pageNumber || 1)
    ),
    metadata: normalizedMetadata,
    lineItems: normalizedLineItems,
    categoryTotals,
    calculatedLineItemsTotal,
    anomalies,
    priceComparisons,
    extractedTerms: (parsed.extractedTerms || []).map((t) => ({
      ...t,
      simpleExplanation: stripMarkdownSymbols(t.simpleExplanation),
      whyOnBill: stripMarkdownSymbols(t.whyOnBill),
    })),
    transparencyScore,
    plainSummary: stripMarkdownSymbols(
      parsed.plainSummary || 'Bill extracted and categorized.'
    ),
    insuranceAnalysis: null,
    queryLetter: null,
  };
}

export async function analyzeInsuranceWithGemini(params: {
  bill: AnalyzedBill;
  policyFile?: UploadedDocPart;
  policyDetails?: {
    insurerName?: string;
    sumInsured?: number;
    roomRentLimitPerDay?: number | null;
    coPayPercentage?: number;
    deductibleAmount?: number;
    notes?: string;
  };
}): Promise<InsuranceAnalysisResult> {
  const ai = getAiClient();
  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

  if (params.policyFile) {
    parts.push({
      inlineData: {
        mimeType: params.policyFile.mimeType,
        data: params.policyFile.base64,
      },
    });
  }

  parts.push({
    text: `Estimate how this health insurance policy applies to the hospital bill below.
Use currency ${params.bill.metadata.currency || 'INR'}. Keep explanations concise and plain text only (no # or * symbols).

Hospital Bill Metadata:
${JSON.stringify(params.bill.metadata)}

Category Totals:
${JSON.stringify(params.bill.categoryTotals)}

Line Items:
${JSON.stringify(
  params.bill.lineItems.map((l) => ({
    itemName: l.originalTerminology,
    category: l.category,
    totalPrice: l.totalPrice,
  }))
)}

User-provided Policy Details:
${JSON.stringify(params.policyDetails || {})}`,
  });

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        systemInstruction:
          'You are a health insurance claim estimation specialist. Keep responses short, clear, and plain text without markdown (# or *). Clearly distinguish estimates from insurer final decisions.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            insurerName: { type: Type.STRING },
            planName: { type: Type.STRING },
            sumInsured: { type: Type.NUMBER },
            roomRentLimitPerDay: { type: Type.NUMBER, nullable: true },
            coPayPercentage: { type: Type.NUMBER },
            deductibleAmount: { type: Type.NUMBER },
            coveredTotalEstimate: { type: Type.NUMBER },
            nonCoveredTotalEstimate: { type: Type.NUMBER },
            proportionateDeductionWarning: { type: Type.STRING, nullable: true },
            estimatedInsurerPayable: { type: Type.NUMBER },
            estimatedPatientPayment: { type: Type.NUMBER },
            explanation: { type: Type.STRING },
            lineDecisions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  itemName: { type: Type.STRING },
                  category: { type: Type.STRING },
                  amount: { type: Type.NUMBER },
                  coverageStatus: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['itemName', 'category', 'amount', 'coverageStatus', 'reason'],
              },
            },
            requiredDocuments: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            disclaimer: { type: Type.STRING },
          },
          required: [
            'insurerName',
            'planName',
            'sumInsured',
            'coPayPercentage',
            'deductibleAmount',
            'coveredTotalEstimate',
            'nonCoveredTotalEstimate',
            'estimatedInsurerPayable',
            'estimatedPatientPayment',
            'explanation',
            'lineDecisions',
            'requiredDocuments',
            'disclaimer',
          ],
        },
      },
    })
  );

  const jsonStr = response.text?.trim();
  if (!jsonStr) throw new Error('Failed to generate insurance analysis.');
  const parsed = JSON.parse(jsonStr) as Omit<InsuranceAnalysisResult, 'analyzedAt'>;

  return {
    ...parsed,
    explanation: stripMarkdownSymbols(parsed.explanation),
    proportionateDeductionWarning: parsed.proportionateDeductionWarning
      ? stripMarkdownSymbols(parsed.proportionateDeductionWarning)
      : null,
    disclaimer: stripMarkdownSymbols(parsed.disclaimer),
    lineDecisions: (parsed.lineDecisions || []).map((d) => ({
      ...d,
      category: normalizeCategory(d.category),
      reason: stripMarkdownSymbols(d.reason),
      coverageStatus:
        d.coverageStatus === 'Likely Covered' ||
        d.coverageStatus === 'Partial / Capped' ||
        d.coverageStatus === 'Likely Excluded'
          ? d.coverageStatus
          : 'Likely Covered',
    })),
    analyzedAt: new Date().toISOString(),
  };
}

export async function generateHospitalQueryLetter(bill: AnalyzedBill): Promise<string> {
  const ai = getAiClient();
  const cur = bill.metadata.currency || 'INR';
  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: `Draft a short, polite clarification letter addressed to the Hospital Billing Department.
Hospital: ${bill.metadata.hospitalName}
Patient: ${bill.metadata.patientName} (ID: ${bill.metadata.patientId})
Invoice: ${bill.metadata.invoiceNumber}
Stay: ${bill.metadata.admissionDate} to ${bill.metadata.dischargeDate}
Total: ${cur} ${bill.metadata.statedTotal}

Flagged Verification Items:
${JSON.stringify(bill.anomalies)}

Formatting rules:
- Plain text ONLY. Do NOT use #, ##, **, or * anywhere.
- Keep it concise and polite, using simple numbered points (1., 2., 3.) for each question.`,
      config: {
        systemInstruction:
          'Write short, polite billing clarification letters in plain text with zero markdown symbols (# or *).',
      },
    })
  );
  return stripMarkdownSymbols(response.text?.trim() || 'Unable to generate clarification letter.');
}

export async function lookupMedicalTermWithGemini(term: string): Promise<MedicalTermEntry> {
  const ai = getAiClient();
  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: `Explain this medical or hospital billing term in 1-2 short, plain English sentences (no markdown symbols): "${term}"`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            term: { type: Type.STRING },
            fullForm: { type: Type.STRING },
            category: { type: Type.STRING },
            simpleExplanation: { type: Type.STRING },
            whyOnBill: { type: Type.STRING },
          },
          required: ['term', 'category', 'simpleExplanation', 'whyOnBill'],
        },
      },
    })
  );

  const parsed = JSON.parse(response.text?.trim() || '{}') as MedicalTermEntry;
  return {
    term: parsed.term || term,
    fullForm: parsed.fullForm || '',
    category: parsed.category || 'Billing Term',
    simpleExplanation: stripMarkdownSymbols(
      parsed.simpleExplanation || 'Medical or hospital billing terminology.'
    ),
    whyOnBill: stripMarkdownSymbols(parsed.whyOnBill || 'Appears on itemized hospital invoices.'),
  };
}

export async function chatWithBillAssistant(params: {
  question: string;
  history: ChatMessage[];
  bill: AnalyzedBill | null;
}): Promise<string> {
  const ai = getAiClient();
  const cur = params.bill?.metadata.currency || 'INR';
  const curSymbol = cur === 'INR' ? '₹' : `${cur} `;

  const compactBillContext = params.bill
    ? {
        metadata: params.bill.metadata,
        categoryTotals: params.bill.categoryTotals,
        lineItems: params.bill.lineItems.map((i) => ({
          item: i.originalTerminology,
          meaning: i.simpleEnglishExplanation,
          category: i.category,
          qty: i.quantity,
          unitPrice: i.unitPrice,
          total: i.totalPrice,
          date: i.billingDate,
          missing: i.missingFields,
        })),
        flaggedForVerification: params.bill.anomalies.map((a) => ({
          entry: a.suspiciousEntry,
          issue: a.issueType,
          reason: a.reasonFlagged,
          amount: a.amountInvolved,
        })),
        priceComparisons: params.bill.priceComparisons,
        insurance: params.bill.insuranceAnalysis
          ? {
              estimatedInsurerPayable: params.bill.insuranceAnalysis.estimatedInsurerPayable,
              estimatedPatientPayment: params.bill.insuranceAnalysis.estimatedPatientPayment,
            }
          : null,
      }
    : null;

  const contextBlock = compactBillContext
    ? `Active Bill (${cur}, format amounts with ${curSymbol}):\n${JSON.stringify(compactBillContext)}`
    : `No bill uploaded yet. Default currency is INR (₹). Answer general hospital billing questions briefly.`;

  const conversationLines = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Patient' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const response = await callWithRetry((model) =>
    ai.models.generateContent({
      model,
      contents: `${contextBlock}

Recent Chat:
${conversationLines}

Patient Question: ${params.question}`,
      config: {
        systemInstruction:
          'You are the ClearMed Assistant. Keep every reply short, simple, and easy to read: maximum 3 to 5 brief sentences or 3 short numbered lines. Use plain text ONLY—NEVER use markdown symbols like #, ##, ###, **, *, or backticks. Use the exact currency from the bill (e.g., ₹ for INR). Never accuse the hospital of fraud; advise polite verification.',
      },
    })
  );

  return stripMarkdownSymbols(
    response.text?.trim() || 'I could not answer right now. Please try again.'
  );
}
