import React, { useMemo, useRef, useState } from 'react';
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import {
  AlertTriangle,
  BookmarkCheck,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  FileUp,
  Info,
  Loader2,
  Mail,
  Search,
  Shield,
} from 'lucide-react';
import {
  BILL_CATEGORIES,
  type AnalyzedBill,
  type AppPage,
  type BillCategory,
  type BillWorkspaceTab,
  type InsuranceAnalysisResult,
  type UserProfile,
} from '../types.ts';
import { fileToBase64Part, formatCurrency, formatShortDate } from '../utils/format.ts';
import { downloadBillAuditPdf } from '../utils/pdfReport.ts';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement);

interface BillWorkspaceProps {
  bill: AnalyzedBill | null;
  activeTab: BillWorkspaceTab;
  onTabChange: (tab: BillWorkspaceTab) => void;
  token: string | null;
  user: UserProfile | null;
  onUpdateBill: (bill: AnalyzedBill) => void;
  onSaveBill: (bill: AnalyzedBill) => Promise<void>;
  isSaving: boolean;
  onNavigate: (page: AppPage, tab?: BillWorkspaceTab) => void;
}

export const BillWorkspace: React.FC<BillWorkspaceProps> = ({
  bill,
  activeTab,
  onTabChange,
  token,
  user,
  onUpdateBill,
  onSaveBill,
  isSaving,
  onNavigate,
}) => {
  // Breakdown filters
  const [selectedCategory, setSelectedCategory] = useState<'All' | BillCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showScoreDetails, setShowScoreDetails] = useState(false);

  // Error & query letter state
  const [severityFilter, setSeverityFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [isGeneratingLetter, setIsGeneratingLetter] = useState(false);
  const [letterError, setLetterError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Price filter
  const [priceFilter, setPriceFilter] = useState<'all' | 'above'>('all');

  // Insurance form state
  const [insurerName, setInsurerName] = useState(
    bill?.insuranceAnalysis?.insurerName || 'Star Health / HDFC ERGO / Niva Bupa'
  );
  const [sumInsured, setSumInsured] = useState(
    String(bill?.insuranceAnalysis?.sumInsured || 500000)
  );
  const [roomRentLimit, setRoomRentLimit] = useState(
    String(bill?.insuranceAnalysis?.roomRentLimitPerDay ?? 5000)
  );
  const [coPay, setCoPay] = useState(String(bill?.insuranceAnalysis?.coPayPercentage ?? 10));
  const [deductible, setDeductible] = useState(
    String(bill?.insuranceAnalysis?.deductibleAmount ?? 0)
  );
  const [policyFile, setPolicyFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [isAnalyzingIns, setIsAnalyzingIns] = useState(false);
  const [insError, setInsError] = useState<string | null>(null);
  const policyFileRef = useRef<HTMLInputElement | null>(null);

  const filteredItems = useMemo(() => {
    if (!bill) return [];
    const q = searchQuery.trim().toLowerCase();
    return bill.lineItems.filter((item) => {
      const catOk = selectedCategory === 'All' || item.category === selectedCategory;
      const qOk =
        !q ||
        item.originalTerminology.toLowerCase().includes(q) ||
        item.simpleEnglishExplanation.toLowerCase().includes(q) ||
        item.reasonForCharge.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [bill, selectedCategory, searchQuery]);

  if (!bill) {
    return (
      <div className="bg-white border border-emerald-950/10 rounded-2xl p-12 text-center max-w-lg mx-auto mt-6">
        <FileText className="w-10 h-10 text-teal-700 mx-auto mb-3" />
        <h2 className="font-display text-lg font-semibold text-[#0b1f1d]">No bill selected</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Upload a hospital invoice or load the sample bill from your dashboard to inspect line
          items, verify charges, and estimate insurance.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors cursor-pointer"
        >
          Upload Hospital Bill
        </button>
      </div>
    );
  }

  const currency = bill.metadata.currency || 'INR';
  const ts = bill.transparencyScore;
  const activeCategories = BILL_CATEGORIES.filter((c) => (bill.categoryTotals[c] || 0) > 0);

  const handleGenerateLetter = async () => {
    setIsGeneratingLetter(true);
    setLetterError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/bills/query-letter', {
        method: 'POST',
        headers,
        body: JSON.stringify({ bill }),
      });
      const data = (await res.json()) as {
        queryLetter?: string;
        bill?: AnalyzedBill;
        error?: string;
      };
      if (!res.ok || !data.queryLetter) {
        throw new Error(data.error || 'Could not generate clarification letter.');
      }
      onUpdateBill(data.bill || { ...bill, queryLetter: data.queryLetter });
    } catch (err) {
      setLetterError(err instanceof Error ? err.message : 'Unable to generate letter.');
    } finally {
      setIsGeneratingLetter(false);
    }
  };

  const handleCopyLetter = async () => {
    if (!bill.queryLetter) return;
    await navigator.clipboard.writeText(bill.queryLetter);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePolicyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setInsError(null);
    try {
      const encoded = await fileToBase64Part(file);
      setPolicyFile({ name: encoded.name, mimeType: encoded.mimeType, base64: encoded.base64 });
    } catch (err) {
      setInsError(err instanceof Error ? err.message : 'Unable to read policy document.');
    }
  };

  const runInsuranceEstimate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAnalyzingIns(true);
    setInsError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/insurance/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          bill,
          policyFile: policyFile || undefined,
          policyDetails: {
            insurerName: insurerName.trim(),
            sumInsured: Number(sumInsured) || 500000,
            roomRentLimitPerDay: roomRentLimit.trim() ? Number(roomRentLimit) : null,
            coPayPercentage: Number(coPay) || 0,
            deductibleAmount: Number(deductible) || 0,
          },
        }),
      });
      const data = (await res.json()) as {
        insuranceAnalysis?: InsuranceAnalysisResult;
        bill?: AnalyzedBill;
        error?: string;
      };
      if (!res.ok || !data.insuranceAnalysis) {
        throw new Error(data.error || 'Insurance estimation failed.');
      }
      onUpdateBill(data.bill || { ...bill, insuranceAnalysis: data.insuranceAnalysis });
    } catch (err) {
      setInsError(err instanceof Error ? err.message : 'Unable to analyze coverage.');
    } finally {
      setIsAnalyzingIns(false);
    }
  };

  const filteredAnomalies = bill.anomalies.filter(
    (a) => severityFilter === 'all' || a.severity === severityFilter
  );
  const itemsWithMissingInfo = bill.lineItems.filter((i) => i.missingFields.length > 0);

  const priceRows = bill.priceComparisons.filter((item) =>
    priceFilter === 'above'
      ? item.varianceStatus === 'above_reference' || item.varianceStatus === 'significantly_above'
      : true
  );

  const insResult = bill.insuranceAnalysis;

  const ct = bill.categoryTotals;
  const medicineTotal = ct['Medicines and Injections'] || 0;
  const roomTotal = (ct['Room Charges'] || 0) + (ct['ICU Charges'] || 0);
  const doctorTotal = ct['Doctor Consultation Fees'] || 0;
  const labTotal = (ct['Laboratory Tests'] || 0) + (ct['Radiology (X-ray, MRI, CT scan)'] || 0);
  const otherTotal = Math.max(
    0,
    bill.calculatedLineItemsTotal - (medicineTotal + roomTotal + doctorTotal + labTotal)
  );

  const reportBarData = {
    labels: activeCategories.map((c) => c.split(' ')[0]),
    datasets: [
      {
        label: `Amount (${currency})`,
        data: activeCategories.map((c) => ct[c]),
        backgroundColor: '#0B2E2B',
        borderRadius: 6,
      },
    ],
  };

  return (
    <div className="space-y-6">
      {/* Unified Deep Pine Bill Summary Banner */}
      <div className="bg-[#0b2e2b] text-white rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-emerald-300 font-medium">
              {bill.metadata.patientName} · ID {bill.metadata.patientId || 'N/A'} ·{' '}
              {formatShortDate(bill.metadata.admissionDate)} —{' '}
              {formatShortDate(bill.metadata.dischargeDate)}
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight mt-1">
              {bill.metadata.hospitalName}
            </h1>
            <p className="text-xs text-emerald-100/80 mt-0.5 font-mono">
              Invoice {bill.metadata.invoiceNumber || 'N/A'} · {bill.metadata.doctorDetails} ·{' '}
              {bill.pageCount} page(s)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <div>
              <p className="text-xs text-emerald-200/80">Billed Total</p>
              <p className="font-mono text-2xl font-bold tabular-nums">
                {formatCurrency(bill.metadata.statedTotal, currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-emerald-200/80">Clarity Score</p>
              <button
                type="button"
                onClick={() => setShowScoreDetails((s) => !s)}
                className="font-mono text-2xl font-bold text-emerald-300 tabular-nums inline-flex items-center gap-1 cursor-pointer"
              >
                {ts.overallScore}/100
                {showScoreDetails ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              {!bill.savedToAccount && (
                <button
                  type="button"
                  onClick={() => (user ? void onSaveBill(bill) : onNavigate('profile'))}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  {user ? (isSaving ? 'Saving...' : 'Save') : 'Sign In to Save'}
                </button>
              )}
              <button
                type="button"
                onClick={() => downloadBillAuditPdf(bill, Boolean(user?.maskPatientIdInExports))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-[#0b2e2b] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                PDF Report
              </button>
            </div>
          </div>
        </div>

        {showScoreDetails && (
          <div className="pt-4 border-t border-white/15 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
            <div>
              <p className="text-emerald-200/80">Descriptions</p>
              <p className="font-mono font-semibold mt-0.5">{ts.breakdown.clearDescriptions}/20</p>
            </div>
            <div>
              <p className="text-emerald-200/80">Quantities</p>
              <p className="font-mono font-semibold mt-0.5">{ts.breakdown.availableQuantities}/20</p>
            </div>
            <div>
              <p className="text-emerald-200/80">Unit Rates</p>
              <p className="font-mono font-semibold mt-0.5">{ts.breakdown.unitPricesPresent}/20</p>
            </div>
            <div>
              <p className="text-emerald-200/80">Metadata &amp; Dates</p>
              <p className="font-mono font-semibold mt-0.5">{ts.breakdown.supportingMetadata}/20</p>
            </div>
            <div>
              <p className="text-emerald-200/80">Math Accuracy</p>
              <p className="font-mono font-semibold mt-0.5">{ts.breakdown.calculationAccuracy}/20</p>
            </div>
          </div>
        )}
      </div>

      {/* Unified Segmented Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-emerald-950/10 rounded-xl w-fit">
        {[
          { id: 'breakdown' as const, label: `Itemized Breakdown (${bill.lineItems.length})` },
          { id: 'errors' as const, label: `Verification (${bill.anomalies.length})` },
          { id: 'prices' as const, label: 'Price Check' },
          { id: 'insurance' as const, label: 'Insurance Estimator' },
          { id: 'report' as const, label: 'Summary & PDF' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#0b2e2b] text-white'
                : 'text-slate-600 hover:text-[#0b1f1d] hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: ITEMIZED BREAKDOWN */}
      {activeTab === 'breakdown' && (
        <div className="space-y-5">
          <div className="bg-white border border-emerald-950/10 rounded-2xl p-5">
            <p className="text-sm text-slate-700 leading-relaxed">{bill.plainSummary}</p>
          </div>

          <div className="bg-white border border-emerald-950/10 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-emerald-950/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('All')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    selectedCategory === 'All'
                      ? 'bg-[#0b2e2b] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  All
                </button>
                {activeCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="relative w-full lg:w-64 shrink-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search line items..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5 font-medium">Item &amp; Plain Explanation</th>
                    <th className="py-3 px-4 font-medium">Category &amp; Reason</th>
                    <th className="py-3 px-4 font-medium text-right">Qty</th>
                    <th className="py-3 px-4 font-medium text-right">Unit Price</th>
                    <th className="py-3 px-5 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3.5 px-5 max-w-md">
                        <div className="font-medium text-[#0b1f1d]">{item.originalTerminology}</div>
                        <p className="text-xs text-slate-600 mt-1">{item.simpleEnglishExplanation}</p>
                        {(item.billingDate || item.missingFields.length > 0) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                            {item.billingDate && (
                              <span className="font-mono">{item.billingDate}</span>
                            )}
                            {item.missingFields.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                                <AlertTriangle className="w-3 h-3" />
                                Missing: {item.missingFields.join(', ')}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="text-xs font-semibold text-teal-800">{item.category}</div>
                        <p className="text-xs text-slate-600 mt-1">{item.reasonForCharge}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {item.quantity !== null ? item.quantity : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {item.unitPrice !== null ? formatCurrency(item.unitPrice, currency) : '—'}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums text-[#0b1f1d]">
                        {formatCurrency(item.totalPrice, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: VERIFICATION & QUERY LETTER */}
      {activeTab === 'errors' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Items below are flagged for calm verification with the hospital billing desk, not as
              accusations.
            </p>
            <div className="flex items-center gap-1 p-1 bg-white border border-emerald-950/10 rounded-lg self-start">
              {(['all', 'high', 'medium', 'low'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    severityFilter === sev
                      ? 'bg-[#0b2e2b] text-white'
                      : 'text-slate-600 hover:text-[#0b1f1d]'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-emerald-950/10 rounded-2xl divide-y divide-slate-100">
            {filteredAnomalies.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-600">
                No discrepancies flagged at this filter level.
              </div>
            ) : (
              filteredAnomalies.map((issue) => (
                <div key={issue.id} className="p-5 space-y-1.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 ${
                          issue.severity === 'high' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      />
                      <h3 className="font-display text-sm font-semibold text-[#0b1f1d]">
                        {issue.suspiciousEntry}
                      </h3>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-slate-500 capitalize">
                        {issue.issueType.replace(/_/g, ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-semibold text-[#0b1f1d] tabular-nums">
                        {formatCurrency(issue.amountInvolved, currency)}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-slate-700">{issue.reasonFlagged}</p>
                  <p className="text-xs text-teal-800 font-medium">
                    Next step: {issue.recommendation}
                  </p>
                </div>
              ))
            )}
          </div>

          {itemsWithMissingInfo.length > 0 && (
            <div className="bg-white border border-emerald-950/10 rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-[#0b1f1d] mb-3">
                Incomplete Entries ({itemsWithMissingInfo.length})
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {itemsWithMissingInfo.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-medium text-[#0b1f1d]">{item.originalTerminology}</span>
                      <span className="text-amber-800 ml-2">
                        Missing: {item.missingFields.join(', ')}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-slate-800">
                      {formatCurrency(item.totalPrice, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Polite Hospital Query Letter */}
          <div className="bg-white border border-emerald-950/10 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0b1f1d]">
                  Hospital Clarification Letter
                </h3>
                <p className="text-xs text-slate-500">
                  Draft a polite itemized inquiry for the billing desk.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {bill.queryLetter && (
                  <button
                    type="button"
                    onClick={() => void handleCopyLetter()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleGenerateLetter()}
                  disabled={isGeneratingLetter}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {isGeneratingLetter ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Drafting...
                    </>
                  ) : (
                    <>
                      <Mail className="w-3.5 h-3.5" />
                      {bill.queryLetter ? 'Regenerate Letter' : 'Draft Polite Letter'}
                    </>
                  )}
                </button>
              </div>
            </div>
            {letterError && <p className="text-xs text-red-700">{letterError}</p>}
            {bill.queryLetter && (
              <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl p-5 leading-relaxed">
                {bill.queryLetter}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PRICE CHECK */}
      {activeTab === 'prices' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Info className="w-4 h-4 text-teal-800 shrink-0" />
              <span>
                NPPA, CGHS &amp; PM-JAY rates vary by city tier, NABH status, and room category.
              </span>
            </div>
            <div className="flex items-center gap-1 p-1 bg-white border border-emerald-950/10 rounded-lg self-start">
              <button
                type="button"
                onClick={() => setPriceFilter('all')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  priceFilter === 'all' ? 'bg-[#0b2e2b] text-white' : 'text-slate-600'
                }`}
              >
                All ({bill.priceComparisons.length})
              </button>
              <button
                type="button"
                onClick={() => setPriceFilter('above')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  priceFilter === 'above' ? 'bg-[#0b2e2b] text-white' : 'text-slate-600'
                }`}
              >
                Above Reference
              </button>
            </div>
          </div>

          <div className="bg-white border border-emerald-950/10 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5 font-medium">Item / Service</th>
                    <th className="py-3 px-4 font-medium text-right">Billed</th>
                    <th className="py-3 px-4 font-medium text-right">Reference Range</th>
                    <th className="py-3 px-4 font-medium">Source &amp; Date</th>
                    <th className="py-3 px-5 font-medium">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {priceRows.map((row, idx) => (
                    <tr key={`${row.itemName}-${idx}`} className="align-top hover:bg-slate-50/70">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-[#0b1f1d]">{row.itemName}</div>
                        <div className="text-xs text-slate-500">{row.category}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums text-[#0b1f1d]">
                        {formatCurrency(row.hospitalChargedPrice, currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.referenceRangeMin, currency)} –{' '}
                        {formatCurrency(row.referenceRangeMax, currency)}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium text-slate-800">{row.referenceSource}</div>
                        <div className="text-slate-500 font-mono">{row.referenceDate}</div>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-600 max-w-xs">
                        <span
                          className={`font-semibold block mb-0.5 ${
                            row.varianceStatus === 'significantly_above'
                              ? 'text-red-700'
                              : row.varianceStatus === 'above_reference'
                                ? 'text-amber-800'
                                : 'text-emerald-700'
                          }`}
                        >
                          {row.varianceStatus.replace(/_/g, ' ')}
                        </span>
                        {row.notes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: INSURANCE ESTIMATOR */}
      {activeTab === 'insurance' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void runInsuranceEstimate(e)}
            className="bg-white border border-emerald-950/10 rounded-2xl p-6 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Insurer / Policy Plan
                </label>
                <input
                  type="text"
                  value={insurerName}
                  onChange={(e) => setInsurerName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sum Insured ({currency})
                </label>
                <input
                  type="number"
                  value={sumInsured}
                  onChange={(e) => setSumInsured(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Room Cap / Day
                </label>
                <input
                  type="number"
                  value={roomRentLimit}
                  onChange={(e) => setRoomRentLimit(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Co-Pay %</label>
                  <input
                    type="number"
                    value={coPay}
                    onChange={(e) => setCoPay(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deductible
                  </label>
                  <input
                    type="number"
                    value={deductible}
                    onChange={(e) => setDeductible(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-3">
                <input
                  ref={policyFileRef}
                  type="file"
                  accept=".pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handlePolicyFile(e)}
                />
                <button
                  type="button"
                  onClick={() => policyFileRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0b2e2b] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <FileUp className="w-4 h-4" />
                  {policyFile ? policyFile.name : 'Attach Policy PDF / Image (Optional)'}
                </button>
                {policyFile && (
                  <button
                    type="button"
                    onClick={() => setPolicyFile(null)}
                    className="text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={isAnalyzingIns}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {isAnalyzingIns ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Estimating...
                  </>
                ) : (
                  <>
                    <Shield className="w-4 h-4" />
                    Estimate Coverage
                  </>
                )}
              </button>
            </div>
            {insError && <p className="text-xs text-red-700">{insError}</p>}
          </form>

          {insResult && (
            <div className="space-y-5">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950">
                <strong>Estimate Only:</strong> {insResult.disclaimer}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-emerald-950/10 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-emerald-950/10">
                <div className="p-5">
                  <p className="text-xs text-slate-500">Est. Insurer Payable</p>
                  <p className="mt-1 font-mono text-xl font-bold text-teal-800 tabular-nums">
                    {formatCurrency(insResult.estimatedInsurerPayable, currency)}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-500">Est. Patient Out-of-Pocket</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#0b1f1d] tabular-nums">
                    {formatCurrency(insResult.estimatedPatientPayment, currency)}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-500">Covered Total</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                    {formatCurrency(insResult.coveredTotalEstimate, currency)}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-500">Non-Covered / Capped</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-amber-800 tabular-nums">
                    {formatCurrency(insResult.nonCoveredTotalEstimate, currency)}
                  </p>
                </div>
              </div>

              {insResult.proportionateDeductionWarning && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-900">
                  <strong>Room Rent Cap Warning:</strong> {insResult.proportionateDeductionWarning}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-2xl p-6">
                  <h3 className="font-display text-sm font-semibold text-[#0b1f1d] mb-2">
                    Deductibles &amp; Coverage Explanation
                  </h3>
                  <p className="text-sm text-slate-700 leading-relaxed">{insResult.explanation}</p>
                </div>
                <div className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-2xl p-6">
                  <h3 className="font-display text-sm font-semibold text-[#0b1f1d] mb-3">
                    Claim Documents Checklist
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700">
                    {insResult.requiredDocuments.map((doc, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckSquare className="w-4 h-4 text-teal-700 shrink-0" />
                        <span>{doc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: SUMMARY & PDF */}
      {activeTab === 'report' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-6 bg-white border border-emerald-950/10 rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-emerald-950/10">
            <div className="p-4">
              <p className="text-xs text-slate-500">Total Bill</p>
              <p className="mt-1 font-mono text-base font-bold text-[#0b1f1d] tabular-nums">
                {formatCurrency(bill.metadata.statedTotal, currency)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500">Room &amp; ICU</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatCurrency(roomTotal, currency)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500">Medicines</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatCurrency(medicineTotal, currency)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500">Doctor Fees</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatCurrency(doctorTotal, currency)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500">Lab &amp; Scans</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatCurrency(labTotal, currency)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-slate-500">Other</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatCurrency(otherTotal, currency)}
              </p>
            </div>
          </div>

          <div className="bg-white border border-emerald-950/10 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-[#0b1f1d]">
                Expense by Category
              </h2>
              <button
                type="button"
                onClick={() => downloadBillAuditPdf(bill, Boolean(user?.maskPatientIdInExports))}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF Audit Report
              </button>
            </div>
            <div className="h-72">
              <Bar
                data={reportBarData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: { y: { beginAtZero: true } },
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
