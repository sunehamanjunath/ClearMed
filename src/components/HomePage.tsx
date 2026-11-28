import React, { useState } from 'react';
import { ArrowRight, FileCheck2, ShieldCheck } from 'lucide-react';
import type { AppPage, BillWorkspaceTab } from '../types.ts';
import { BackgroundFlow } from './BackgroundFlow.tsx';

interface HomePageProps {
  onNavigate: (page: AppPage, tab?: BillWorkspaceTab) => void;
  onAnalyzeSample: () => Promise<void>;
  isAnalyzingSample: boolean;
  savedBillsCount: number;
  hasActiveBill: boolean;
}

export const HomePage: React.FC<HomePageProps> = ({
  onNavigate,
  onAnalyzeSample,
  isAnalyzingSample,
  savedBillsCount,
  hasActiveBill,
}) => {
  const [heroImgError, setHeroImgError] = useState(false);

  return (
    <div className="relative min-h-screen bg-[#f5f7f6] text-[#0b1f1d] flex flex-col">
      <BackgroundFlow variant="home" />
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#f5f7f6]/90 backdrop-blur border-b border-emerald-950/10">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-lg font-display font-bold tracking-tight text-[#0b2e2b] whitespace-nowrap shrink-0 cursor-pointer"
          >
            ClearMed
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="hover:text-[#0b2e2b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate(hasActiveBill ? 'review' : 'upload')}
              className="hover:text-[#0b2e2b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Bill Review
            </button>
            <button
              type="button"
              onClick={() => onNavigate('dictionary')}
              className="hover:text-[#0b2e2b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dictionary
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="hover:text-[#0b2e2b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Assistant
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="hover:text-[#0b2e2b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Account
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Upload Bill
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1">
        {/* Clean Editorial Hero */}
        <section className="max-w-6xl mx-auto px-6 pt-12 pb-14 lg:pt-20 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-semibold tracking-wide text-teal-800 mb-3">
                Medical Billing Clarity · Plain-English Review
              </p>
              <h1
                className="font-display font-bold tracking-tight text-[#0b1f1d] leading-[1.08] mb-5"
                style={{ fontSize: 'clamp(2.35rem, 4vw, 3.6rem)', textWrap: 'balance' }}
              >
                Read every hospital charge with confidence.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-lg mb-8">
                Upload PDFs or scan paper invoices with your camera. ClearMed translates
                medical codes into plain English, flags billing errors for polite verification, and
                estimates insurance payouts.
              </p>

              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onNavigate('upload')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Upload Hospital Bill
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onAnalyzeSample}
                  disabled={isAnalyzingSample}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-[#0b2e2b] bg-white border border-emerald-950/15 hover:bg-emerald-50/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {isAnalyzingSample ? 'Analyzing Sample...' : 'Try Sample Bill'}
                </button>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span>Multi-page PDF, JPG &amp; PNG</span>
                <span aria-hidden="true">·</span>
                <span>NPPA, CGHS &amp; PM-JAY Benchmarks</span>
                {savedBillsCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('dashboard')}
                      className="text-teal-800 font-semibold hover:underline cursor-pointer"
                    >
                      View {savedBillsCount} saved bill{savedBillsCount === 1 ? '' : 's'}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[340px] lg:min-h-[430px] rounded-2xl overflow-hidden border border-emerald-950/10 bg-[#0b2e2b]">
                {!heroImgError ? (
                  <img
                    src="/src/assets/images/hero_medical_billing_1795880076674.jpg"
                    alt="Patient calmly reviewing a hospital discharge summary and itemized medical bill at a sunlit wooden desk"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-10 text-center text-white">
                    <FileCheck2 className="w-12 h-12 text-emerald-300 mb-3" />
                    <p className="font-display font-semibold text-lg">
                      Clear Itemized Verification
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Single High-Contrast Deep Pine Process Strip */}
        <section className="relative overflow-hidden bg-[#0b2e2b] text-white py-14">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(52,211,153,0.18),_transparent_55%),radial-gradient(ellipse_at_bottom_left,_rgba(20,184,166,0.14),_transparent_55%)]"
          />
          <div className="relative z-10 max-w-6xl mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="text-xs font-medium text-emerald-300 mb-1.5">Simple Three-Step Review</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                  From dense hospital paperwork to one clear ledger.
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('dictionary')}
                className="text-xs font-semibold text-emerald-200 hover:text-white hover:underline whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
              >
                Browse Medical Dictionary →
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="text-left p-6 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
              >
                <p className="font-mono text-xs text-emerald-300 mb-2">01 · Scan &amp; Extract</p>
                <h3 className="font-display text-lg font-semibold mb-2">Multi-Page OCR</h3>
                <p className="text-sm text-emerald-100/80 leading-relaxed">
                  Combine PDFs, photos, or live camera captures into 11 understandable billing
                  categories.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigate(hasActiveBill ? 'review' : 'upload', 'errors')}
                className="text-left p-6 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
              >
                <p className="font-mono text-xs text-emerald-300 mb-2">02 · Verify &amp; Compare</p>
                <h3 className="font-display text-lg font-semibold mb-2">Audit &amp; Reference Rates</h3>
                <p className="text-sm text-emerald-100/80 leading-relaxed">
                  Catch duplicate medicines, math mismatches, and compare charges against NPPA,
                  CGHS, and PM-JAY schedules.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigate(hasActiveBill ? 'review' : 'upload', 'insurance')}
                className="text-left p-6 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
              >
                <p className="font-mono text-xs text-emerald-300 mb-2">03 · Claim &amp; Export</p>
                <h3 className="font-display text-lg font-semibold mb-2">Insurance &amp; PDF Report</h3>
                <p className="text-sm text-emerald-100/80 leading-relaxed">
                  Estimate room caps and out-of-pocket costs, draft polite billing queries, and
                  download a clean PDF summary.
                </p>
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 bg-[#f5f7f6]/90 border-t border-emerald-950/10 py-6">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-800" />
            ClearMed · Educational bill clarity tool. Verify final totals with your hospital
            and insurer.
          </span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="hover:text-[#0b2e2b] cursor-pointer"
            >
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="hover:text-[#0b2e2b] cursor-pointer"
            >
              Account &amp; Privacy
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
