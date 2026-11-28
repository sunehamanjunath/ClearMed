import React from 'react';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { Doughnut } from 'react-chartjs-2';
import { ArrowRight, FilePlus2, FileText, AlertTriangle } from 'lucide-react';
import {
  BILL_CATEGORIES,
  type AnalyzedBill,
  type AppPage,
  type BillWorkspaceTab,
  type UserProfile,
} from '../types.ts';
import { formatCurrency, formatShortDate } from '../utils/format.ts';

ChartJS.register(ArcElement, Tooltip, Legend);

interface DashboardPageProps {
  user: UserProfile | null;
  bills: AnalyzedBill[];
  activeBill: AnalyzedBill | null;
  onSelectBill: (bill: AnalyzedBill) => void;
  onNavigate: (page: AppPage, tab?: BillWorkspaceTab) => void;
  onAnalyzeSample: () => Promise<void>;
  isAnalyzingSample: boolean;
}

const CHART_PALETTE = [
  '#0B2E2B',
  '#0D9488',
  '#0284C7',
  '#D97706',
  '#059669',
  '#4F46E5',
  '#DC2626',
  '#64748B',
  '#14B8A6',
  '#7C3AED',
  '#94A3B8',
];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  user,
  bills,
  activeBill,
  onSelectBill,
  onNavigate,
  onAnalyzeSample,
  isAnalyzingSample,
}) => {
  const allBills = bills.length > 0 ? bills : activeBill ? [activeBill] : [];
  const focusBill = activeBill || allBills[0] || null;

  const totalSpend = allBills.reduce((s, b) => s + (b.metadata.statedTotal || 0), 0);
  const totalFlagged = allBills.reduce(
    (s, b) => s + b.anomalies.reduce((aSum, a) => aSum + (a.amountInvolved || 0), 0),
    0
  );
  const avgScore =
    allBills.length > 0
      ? Math.round(
          allBills.reduce((s, b) => s + b.transparencyScore.overallScore, 0) / allBills.length
        )
      : 0;

  const nonZeroCategories = focusBill
    ? BILL_CATEGORIES.filter((cat) => (focusBill.categoryTotals[cat] || 0) > 0)
    : [];

  const doughnutData = {
    labels: nonZeroCategories,
    datasets: [
      {
        data: nonZeroCategories.map((cat) => focusBill?.categoryTotals[cat] || 0),
        backgroundColor: nonZeroCategories.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length]),
        borderWidth: 2,
        borderColor: '#FFFFFF',
      },
    ],
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0b1f1d]">
            {user ? `${user.name.split(' ')[0]}’s Ledger` : 'Billing Overview'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {allBills.length > 0
              ? `${allBills.length} hospital bill${allBills.length === 1 ? '' : 's'} analyzed`
              : 'Upload a bill or try a sample invoice to start reviewing charges.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" />
          Upload Bill
        </button>
      </div>

      {allBills.length === 0 ? (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-12 text-center max-w-xl mx-auto mt-6">
          <FileText className="w-10 h-10 text-teal-700 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-[#0b1f1d]">
            Your ledger is ready
          </h2>
          <p className="text-sm text-slate-600 mt-1.5">
            Upload a multi-page PDF, photo, or camera scan to inspect itemized charges and verify
            duplicates or calculation errors.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors cursor-pointer"
            >
              Upload Hospital Bill
            </button>
            <button
              type="button"
              onClick={onAnalyzeSample}
              disabled={isAnalyzingSample}
              className="px-5 py-2.5 text-sm font-medium text-[#0b2e2b] bg-white border border-emerald-950/15 hover:bg-emerald-50/60 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {isAnalyzingSample ? 'Analyzing Sample...' : 'Load Sample Bill'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Clean 3-Metric Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-emerald-950/10 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-emerald-950/10">
            <div className="p-6">
              <p className="text-xs font-medium text-slate-500">Total Billed</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#0b1f1d] tabular-nums">
                {formatCurrency(totalSpend, focusBill?.metadata.currency)}
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs font-medium text-slate-500">Flagged for Verification</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
                {formatCurrency(totalFlagged, focusBill?.metadata.currency)}
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs font-medium text-slate-500">Avg. Transparency Score</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-teal-800 tabular-nums">
                {avgScore} / 100
              </p>
            </div>
          </div>

          {/* 2-Column Core: Active Breakdown Chart + Saved Bills List */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0b1f1d]">
                    Expense Mix
                  </h2>
                  <p className="text-xs text-slate-500 truncate max-w-[240px]">
                    {focusBill?.metadata.hospitalName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('review', 'breakdown')}
                  className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                >
                  Open Review →
                </button>
              </div>
              <div className="h-64 flex items-center justify-center">
                {nonZeroCategories.length > 0 ? (
                  <Doughnut
                    data={doughnutData}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      cutout: '62%',
                      plugins: {
                        legend: {
                          position: 'bottom',
                          labels: { boxWidth: 10, font: { size: 11 } },
                        },
                      },
                    }}
                  />
                ) : (
                  <p className="text-sm text-slate-500">No category breakdown yet.</p>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-6 py-4 border-b border-emerald-950/10 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-[#0b1f1d]">
                  Hospital Bills
                </h2>
                {!user && (
                  <button
                    type="button"
                    onClick={() => onNavigate('profile')}
                    className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                  >
                    Sign in to save history
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 flex-1">
                {allBills.map((bill) => {
                  const selected = focusBill?.id === bill.id;
                  return (
                    <div
                      key={bill.id}
                      className={`px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors ${
                        selected ? 'bg-teal-50/40' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-[#0b1f1d] truncate">
                          {bill.metadata.hospitalName}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5 font-mono">
                          <span>{bill.metadata.invoiceNumber || 'Invoice'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(bill.metadata.admissionDate)}</span>
                          {bill.anomalies.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-amber-800 font-sans font-medium">
                                <AlertTriangle className="w-3 h-3" />
                                {bill.anomalies.length} flagged
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <span className="font-mono text-sm font-semibold text-[#0b1f1d] tabular-nums">
                          {formatCurrency(bill.metadata.statedTotal, bill.metadata.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectBill(bill);
                            onNavigate('review', 'breakdown');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                        >
                          Review
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
