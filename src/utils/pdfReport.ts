import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BILL_CATEGORIES, type AnalyzedBill } from '../types.ts';
import { normalizeCurrencyCode } from './format.ts';

function fmtAmount(amount: number | null | undefined, currency: string): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '-';
  const code = normalizeCurrencyCode(currency);
  const prefix = code === 'INR' ? 'Rs. ' : `${code} `;
  return `${prefix}${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function downloadBillAuditPdf(bill: AnalyzedBill, maskPatientId = false): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const currency = bill.metadata.currency || 'INR';
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text('ClearMed — Hospital Bill Audit Report', 40, 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated on ${new Date().toLocaleDateString('en-IN', { dateStyle: 'medium' })}`, 40, 64);

  const patientIdDisplay = maskPatientId
    ? `****${(bill.metadata.patientId || '').slice(-4)}`
    : bill.metadata.patientId || 'Not specified';

  // Metadata Table
  autoTable(doc, {
    startY: 80,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 5, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
    head: [['Hospital & Invoice Summary', 'Details']],
    body: [
      ['Hospital', `${bill.metadata.hospitalName} (${bill.metadata.hospitalCity || 'N/A'})`],
      ['Patient Name / ID', `${bill.metadata.patientName} · ID: ${patientIdDisplay}`],
      ['Invoice Number', bill.metadata.invoiceNumber || 'Not specified'],
      [
        'Stay Period',
        `${bill.metadata.admissionDate || 'N/A'} to ${bill.metadata.dischargeDate || 'N/A'}`,
      ],
      ['Attending Doctor', bill.metadata.doctorDetails || 'Not specified'],
      ['Stated Grand Total', fmtAmount(bill.metadata.statedTotal, currency)],
      ['Calculated Line Total', fmtAmount(bill.calculatedLineItemsTotal, currency)],
      ['Bill Transparency Score', `${bill.transparencyScore.overallScore} / 100 (Documentation Clarity)`],
    ],
  });

  // Summary Narrative
  let nextY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 260;
  nextY += 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('Plain-English Summary', 40, nextY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const summaryLines = doc.splitTextToSize(bill.plainSummary, pageWidth - 80);
  doc.text(summaryLines, 40, nextY + 15);
  nextY += 15 + summaryLines.length * 12 + 12;

  // Category Breakdown
  const catRows = BILL_CATEGORIES.filter((cat) => (bill.categoryTotals[cat] || 0) > 0).map((cat) => [
    cat,
    fmtAmount(bill.categoryTotals[cat], currency),
    bill.metadata.statedTotal > 0
      ? `${((bill.categoryTotals[cat] / bill.metadata.statedTotal) * 100).toFixed(1)}%`
      : '-',
  ]);

  autoTable(doc, {
    startY: nextY,
    theme: 'striped',
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    head: [['Expense Category', 'Total Amount', 'Share of Bill']],
    body: catRows,
  });

  nextY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 120;
  nextY += 20;

  // Anomalies / Verification Items
  if (bill.anomalies.length > 0) {
    autoTable(doc, {
      startY: nextY,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [180, 83, 9], textColor: 255 },
      head: [['Entry Flagged for Verification', 'Issue Type', 'Amount Involved', 'Recommended Verification']],
      body: bill.anomalies.map((a) => [
        a.suspiciousEntry,
        a.issueType.replace(/_/g, ' '),
        fmtAmount(a.amountInvolved, currency),
        `${a.reasonFlagged} Action: ${a.recommendation}`,
      ]),
    });
    nextY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 100;
    nextY += 20;
  }

  // Itemized Charges
  autoTable(doc, {
    startY: nextY,
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    head: [['Original Item', 'Simple Explanation', 'Category', 'Qty', 'Unit Price', 'Total']],
    body: bill.lineItems.map((item) => [
      item.originalTerminology,
      item.simpleEnglishExplanation,
      item.category,
      item.quantity !== null ? String(item.quantity) : 'Missing',
      item.unitPrice !== null ? fmtAmount(item.unitPrice, currency) : 'Missing',
      fmtAmount(item.totalPrice, currency),
    ]),
  });

  // Footer Disclaimer
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Disclaimer: ClearMed flags entries for patient verification and estimates coverage. Verify final figures with the hospital and insurer.',
      40,
      doc.internal.pageSize.getHeight() - 24
    );
  }

  const safeInvoice = (bill.metadata.invoiceNumber || 'Audit').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`ClearMed_Bill_Audit_${safeInvoice}.pdf`);
}
