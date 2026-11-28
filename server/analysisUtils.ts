import { BILL_CATEGORIES } from '../src/types.ts';
import type {
  BillCategory,
  BillLineItem,
  BillMetadata,
  BillingAnomaly,
  TransparencyScore,
} from '../src/types.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDateSafe(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  // Support YYYY-MM-DD or DD/MM/YYYY or DD-MM-YYYY
  const ddmmyyyy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (ddmmyyyy) {
    const day = Number(ddmmyyyy[1]);
    const month = Number(ddmmyyyy[2]) - 1;
    const year = Number(ddmmyyyy[3]);
    const dt = new Date(year, month, day);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function computeCategoryTotals(items: BillLineItem[]): Record<BillCategory, number> {
  const totals = {} as Record<BillCategory, number>;
  for (const cat of BILL_CATEGORIES) {
    totals[cat] = 0;
  }
  for (const item of items) {
    const cat = BILL_CATEGORIES.includes(item.category) ? item.category : 'Procedures';
    totals[cat] = round2((totals[cat] || 0) + (Number(item.totalPrice) || 0));
  }
  return totals;
}

function formatAmt(amount: number, currency?: string): string {
  const c = (currency || 'INR').trim().toUpperCase();
  const sym = c === 'INR' || c === 'RS' || c === 'RS.' || c === '₹' ? '₹' : `${c} `;
  return `${sym}${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function runDeterministicBillingChecks(
  metadata: BillMetadata,
  items: BillLineItem[],
  aiAnomalies: BillingAnomaly[]
): {
  anomalies: BillingAnomaly[];
  calculatedLineItemsTotal: number;
  transparencyScore: TransparencyScore;
} {
  const deterministic: BillingAnomaly[] = [];
  let seq = 1;
  const nextId = () => `det-${seq++}`;
  const cur = metadata.currency || 'INR';

  const calculatedLineItemsTotal = round2(
    items.reduce((acc, item) => acc + (Number(item.totalPrice) || 0), 0)
  );

  // 1. Check line-level math errors (qty * unitPrice != totalPrice)
  for (const item of items) {
    if (
      item.quantity !== null &&
      item.unitPrice !== null &&
      item.quantity > 0 &&
      item.unitPrice >= 0
    ) {
      const expected = round2(item.quantity * item.unitPrice);
      const diff = round2(Math.abs(expected - item.totalPrice));
      if (diff > 1.5) {
        deterministic.push({
          id: nextId(),
          suspiciousEntry: item.originalTerminology,
          issueType: 'quantity_math_error',
          reasonFlagged: `Qty (${item.quantity}) x Unit Price (${formatAmt(item.unitPrice, cur)}) = ${formatAmt(expected, cur)}, but billed ${formatAmt(item.totalPrice, cur)}.`,
          amountInvolved: diff,
          simpleExplanation: `Arithmetic difference of ${formatAmt(diff, cur)} between rate and line total.`,
          recommendation: 'Ask the billing desk to recalculate this line against the unit rate.',
          severity: diff > 500 ? 'high' : 'medium',
          source: 'math_check',
        });
      }
    }
  }

  // 2. Check subtotal / stated total mismatch
  if (metadata.statedTotal > 0) {
    const discount = metadata.statedDiscount ?? 0;
    const expectedNet = round2(calculatedLineItemsTotal - discount);
    const totalDiff = round2(Math.abs(expectedNet - metadata.statedTotal));
    const taxes = metadata.statedTaxes ?? 0;
    const expectedWithTaxes = round2(calculatedLineItemsTotal + taxes - discount);
    const diffWithTax = round2(Math.abs(expectedWithTaxes - metadata.statedTotal));
    const minDiff = Math.min(totalDiff, diffWithTax);

    if (minDiff > 5) {
      deterministic.push({
        id: nextId(),
        suspiciousEntry: `Invoice Grand Total (${metadata.invoiceNumber || 'Summary'})`,
        issueType: 'subtotal_mismatch',
        reasonFlagged: `Itemized sum (${formatAmt(calculatedLineItemsTotal, cur)}) differs from stated total (${formatAmt(metadata.statedTotal, cur)}) by ${formatAmt(minDiff, cur)}.`,
        amountInvolved: minDiff,
        simpleExplanation: 'The itemized lines do not add up cleanly to the final total, which can indicate rounding, discount, or a missing page.',
        recommendation: 'Verify all pages are uploaded and request a final reconciliation sheet.',
        severity: minDiff > 1000 ? 'high' : 'medium',
        source: 'math_check',
      });
    }
  }

  // 3. Duplicate entries & unit price variance for identical normalized descriptions
  const byNormalized = new Map<string, BillLineItem[]>();
  for (const item of items) {
    const key = normalizeText(item.originalTerminology);
    if (key.length < 3) continue;
    const list = byNormalized.get(key) ?? [];
    list.push(item);
    byNormalized.set(key, list);
  }

  for (const [, group] of byNormalized.entries()) {
    if (group.length > 1) {
      // Check if same date & same price (likely duplicate) OR different unit prices
      const unitPrices = Array.from(
        new Set(group.map((g) => g.unitPrice).filter((p): p is number => p !== null && p > 0))
      );
      if (unitPrices.length > 1) {
        const minP = Math.min(...unitPrices);
        const maxP = Math.max(...unitPrices);
        deterministic.push({
          id: nextId(),
          suspiciousEntry: group[0].originalTerminology,
          issueType: 'unit_price_variance',
          reasonFlagged: `Same item appears ${group.length} times with varying unit prices (${minP.toFixed(2)} to ${maxP.toFixed(2)}).`,
          amountInvolved: round2(maxP - minP),
          simpleExplanation: 'The unit rate charged for the exact same item changed across entries on your bill.',
          recommendation: 'Ask the pharmacy or ward billing team why different unit prices were applied for the same item.',
          severity: 'medium',
          source: 'math_check',
        });
      }

      // Check exact duplicate on same billingDate or same amount in Medicines/Tests/Procedures
      const seenDateAmount = new Set<string>();
      for (const entry of group) {
        const sig = `${entry.billingDate || 'nodate'}|${entry.totalPrice}`;
        if (seenDateAmount.has(sig)) {
          const isMed = entry.category === 'Medicines and Injections';
          deterministic.push({
            id: nextId(),
            suspiciousEntry: entry.originalTerminology,
            issueType: isMed ? 'repeated_medicine' : 'duplicate_charge',
            reasonFlagged: `Identical entry "${entry.originalTerminology}" for ${entry.totalPrice.toFixed(2)} appears multiple times${entry.billingDate ? ` on ${entry.billingDate}` : ''}.`,
            amountInvolved: entry.totalPrice,
            simpleExplanation: isMed
              ? 'This medication appears to be billed more than once with the same amount/date. Sometimes ward stock and pharmacy issue are double-posted.'
              : 'An identical charge and amount appeared multiple times on the bill. It may be intentional repeat dosing/testing or a duplicate posting.',
            recommendation: 'Cross-check against your discharge summary, nursing medication chart, or lab report count.',
            severity: entry.totalPrice >= 1000 ? 'high' : 'medium',
            source: 'math_check',
          });
          break;
        }
        seenDateAmount.add(sig);
      }
    }
  }

  // 4. Charges outside admission period
  const admitDt = parseDateSafe(metadata.admissionDate);
  const dischargeDt = parseDateSafe(metadata.dischargeDate);
  if (admitDt && dischargeDt) {
    for (const item of items) {
      const itemDt = parseDateSafe(item.billingDate);
      if (itemDt) {
        // Allow 1-day tolerance around admission/discharge for pre-admit ER or late billing, flag > 1 day outside
        const oneDayMs = 24 * 60 * 60 * 1000;
        if (itemDt.getTime() < admitDt.getTime() - oneDayMs || itemDt.getTime() > dischargeDt.getTime() + oneDayMs) {
          deterministic.push({
            id: nextId(),
            suspiciousEntry: `${item.originalTerminology} (${item.billingDate})`,
            issueType: 'outside_admission_period',
            reasonFlagged: `Charge dated ${item.billingDate} falls outside recorded stay (${metadata.admissionDate} to ${metadata.dischargeDate}).`,
            amountInvolved: item.totalPrice,
            simpleExplanation: 'This charge carries a date outside your recorded admission and discharge dates.',
            recommendation: 'Confirm whether this was an outpatient pre-admission test or an erroneous date posting.',
            severity: 'medium',
            source: 'math_check',
          });
        }
      }
    }
  }

  // 5. Missing info & vague descriptions
  const vagueKeywords = ['misc', 'miscellaneous', 'other charges', 'sundries', 'general charges', 'package diff', 'consumables'];
  for (const item of items) {
    const norm = normalizeText(item.originalTerminology);
    const isVague = norm.length < 4 || vagueKeywords.some((kw) => norm === kw);
    if (isVague || item.missingFields.includes('unclearDescription')) {
      deterministic.push({
        id: nextId(),
        suspiciousEntry: item.originalTerminology || 'Unnamed Line Item',
        issueType: 'missing_description',
        reasonFlagged: 'Description is generic or incomplete without specifying exact service, medicine, or consumable.',
        amountInvolved: item.totalPrice,
        simpleExplanation: 'Vague billing labels make it hard for patients and insurers to verify what was actually provided.',
        recommendation: 'Request an itemized breakup specifying the exact items or services included.',
        severity: item.totalPrice >= 1000 ? 'high' : 'low',
        source: 'math_check',
      });
    }
  }

  // Merge AI anomalies without blatant duplication of identical math_check findings
  const seenKeys = new Set(
    deterministic.map((d) => `${d.issueType}|${normalizeText(d.suspiciousEntry)}`)
  );
  const mergedAnomalies: BillingAnomaly[] = [...deterministic];
  for (const aiItem of aiAnomalies) {
    const key = `${aiItem.issueType}|${normalizeText(aiItem.suspiciousEntry)}`;
    if (!seenKeys.has(key)) {
      mergedAnomalies.push({
        ...aiItem,
        source: 'ai_audit',
      });
      seenKeys.add(key);
    }
  }

  // 6. Compute Bill Transparency Score (0-100 across 5 pillars of 20 points each)
  const totalCount = Math.max(items.length, 1);
  const clearCount = items.filter(
    (i) => !i.missingFields.includes('unclearDescription') && normalizeText(i.originalTerminology).length >= 4
  ).length;
  const qtyCount = items.filter((i) => i.quantity !== null && i.quantity > 0).length;
  const unitPriceCount = items.filter((i) => i.unitPrice !== null && i.unitPrice > 0).length;

  const clearDescriptions = Math.round((clearCount / totalCount) * 20);
  const availableQuantities = Math.round((qtyCount / totalCount) * 20);
  const unitPricesPresent = Math.round((unitPriceCount / totalCount) * 20);

  let supportingMetadata = 0;
  if (metadata.hospitalName && metadata.hospitalName !== 'Not specified') supportingMetadata += 4;
  if (metadata.invoiceNumber && metadata.invoiceNumber !== 'Not specified') supportingMetadata += 4;
  if (metadata.admissionDate && metadata.dischargeDate) supportingMetadata += 4;
  if (metadata.doctorDetails && metadata.doctorDetails !== 'Not specified') supportingMetadata += 4;
  if (items.some((i) => Boolean(i.billingDate))) supportingMetadata += 4;

  const mathErrors = deterministic.filter(
    (d) => d.issueType === 'quantity_math_error' || d.issueType === 'subtotal_mismatch'
  ).length;
  const calculationAccuracy = Math.max(0, 20 - mathErrors * 7);

  const overallScore =
    clearDescriptions +
    availableQuantities +
    unitPricesPresent +
    supportingMetadata +
    calculationAccuracy;

  const improvementNotes: string[] = [];
  if (availableQuantities < 16) improvementNotes.push('Several line items omit exact quantities or duration.');
  if (unitPricesPresent < 16) improvementNotes.push('Some charges list only a lump-sum total without per-unit rates.');
  if (clearDescriptions < 18) improvementNotes.push('A few entries use generic labels instead of specific item names.');
  if (calculationAccuracy < 20) improvementNotes.push('Arithmetic discrepancies were found between quantities/subtotals and stated totals.');
  if (supportingMetadata < 16) improvementNotes.push('Key invoice metadata (dates, doctor details, or invoice ID) is partially missing.');
  if (improvementNotes.length === 0) {
    improvementNotes.push('All core itemized fields, unit rates, and subtotals are clearly documented.');
  }

  const summary =
    overallScore >= 85
      ? 'High Documentation Clarity — Line items include clear descriptions, quantities, unit prices, and consistent totals.'
      : overallScore >= 65
        ? 'Moderate Documentation Clarity — Most charges are itemized, though some unit rates, dates, or descriptions need clarification.'
        : 'Low Documentation Clarity — Multiple entries lack unit prices, quantities, or specific item descriptions. Request an itemized breakup.';

  return {
    anomalies: mergedAnomalies,
    calculatedLineItemsTotal,
    transparencyScore: {
      overallScore,
      breakdown: {
        clearDescriptions,
        availableQuantities,
        unitPricesPresent,
        supportingMetadata,
        calculationAccuracy,
      },
      summary,
      improvementNotes,
    },
  };
}
