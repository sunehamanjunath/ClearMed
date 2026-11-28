import React, { useEffect, useState } from 'react';
import { Loader2, Search, Sparkles } from 'lucide-react';
import type { AnalyzedBill, MedicalTermCategory, MedicalTermEntry } from '../types.ts';

interface MedicalDictionaryPageProps {
  activeBill: AnalyzedBill | null;
}

const CATEGORIES: Array<'All' | MedicalTermCategory> = [
  'All',
  'Abbreviation',
  'Laboratory Test',
  'Surgery',
  'Medicine',
  'Diagnostic Procedure',
  'Billing Term',
];

export const MedicalDictionaryPage: React.FC<MedicalDictionaryPageProps> = ({ activeBill }) => {
  const [terms, setTerms] = useState<MedicalTermEntry[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | MedicalTermCategory>('All');
  const [isLoading, setIsLoading] = useState(true);
  const [lookupResult, setLookupResult] = useState<MedicalTermEntry | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        if (category !== 'All') params.set('category', category);
        const res = await fetch(`/api/dictionary?${params.toString()}`);
        const data = (await res.json()) as { terms?: MedicalTermEntry[] };
        if (!cancelled && data.terms) {
          setTerms(data.terms);
        }
      } catch {
        // Ignore transient error
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [query, category]);

  const handleDecodeCustomTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setIsLookingUp(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await fetch('/api/dictionary/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term: query.trim() }),
      });
      const data = (await res.json()) as { entry?: MedicalTermEntry; error?: string };
      if (!res.ok || !data.entry) {
        throw new Error(data.error || 'Could not decode this medical term.');
      }
      setLookupResult(data.entry);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setIsLookingUp(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#0b1f1d]">Medical Dictionary</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Decode abbreviations, lab tests, medicines, procedures, and billing terms in simple
          English.
        </p>
      </div>

      <form
        onSubmit={(e) => void handleDecodeCustomTerm(e)}
        className="bg-white border border-emerald-950/10 rounded-2xl p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search or decode any term (e.g., CBC, CECT, RMO, Monocef)..."
              className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <button
            type="submit"
            disabled={!query.trim() || isLookingUp}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isLookingUp ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Decoding...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Decode Custom Term
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                category === cat
                  ? 'bg-[#0b2e2b] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </form>

      {lookupError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {lookupError}
        </div>
      )}

      {lookupResult && (
        <div className="bg-emerald-50/70 border border-emerald-950/15 rounded-2xl p-6 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[#0b1f1d]">
              {lookupResult.term}
              {lookupResult.fullForm && (
                <span className="text-sm font-normal text-slate-600 ml-2">
                  — {lookupResult.fullForm}
                </span>
              )}
            </h2>
            <span className="text-xs font-semibold text-teal-800">{lookupResult.category}</span>
          </div>
          <p className="text-sm text-slate-800 leading-relaxed">{lookupResult.simpleExplanation}</p>
          <p className="text-xs text-slate-600">
            <strong className="text-slate-800">Why on a bill:</strong> {lookupResult.whyOnBill}
          </p>
        </div>
      )}

      <div className="bg-white border border-emerald-950/10 rounded-2xl divide-y divide-slate-100">
        {activeBill && activeBill.extractedTerms.length > 0 && !query.trim() && category === 'All' && (
          <div className="p-5 bg-teal-50/30">
            <p className="text-xs font-semibold text-teal-900 mb-3">
              From your active bill ({activeBill.metadata.hospitalName})
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeBill.extractedTerms.slice(0, 6).map((t, i) => (
                <div key={`bill-term-${i}`} className="text-xs">
                  <span className="font-semibold text-[#0b1f1d]">{t.term}</span>
                  {t.fullForm && <span className="text-slate-500"> · {t.fullForm}</span>}
                  <p className="text-slate-700 mt-0.5">{t.simpleExplanation}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading glossary...</div>
        ) : terms.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No glossary match for &ldquo;{query}&rdquo;. Use &ldquo;Decode Custom Term&rdquo; above.
          </div>
        ) : (
          terms.map((entry) => (
            <div key={entry.term} className="p-5 hover:bg-slate-50/60 transition-colors">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-[#0b1f1d]">
                  {entry.term}
                  {entry.fullForm && (
                    <span className="text-xs font-normal text-slate-500 ml-2">
                      {entry.fullForm}
                    </span>
                  )}
                </h3>
                <span className="text-xs font-medium text-teal-800">{entry.category}</span>
              </div>
              <p className="text-sm text-slate-700 mt-1">{entry.simpleExplanation}</p>
              <p className="text-xs text-slate-500 mt-1">Why billed: {entry.whyOnBill}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
