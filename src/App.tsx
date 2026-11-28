import React, { useState } from 'react';
import {
  BookOpen,
  FileCheck2,
  FilePlus2,
  Home,
  LayoutDashboard,
  Menu,
  MessageSquare,
  User,
  X,
} from 'lucide-react';
import type { AnalyzedBill, AppPage, BillWorkspaceTab, UserProfile } from './types.ts';
import { HomePage } from './components/HomePage.tsx';
import { DashboardPage } from './components/DashboardPage.tsx';
import { UploadBillPage } from './components/UploadBillPage.tsx';
import { BillWorkspace } from './components/BillWorkspace.tsx';
import { MedicalDictionaryPage } from './components/MedicalDictionaryPage.tsx';
import { AssistantPage } from './components/AssistantPage.tsx';
import { ProfilePage } from './components/ProfilePage.tsx';
import { BackgroundFlow } from './components/BackgroundFlow.tsx';

const NAV_ITEMS: Array<{
  id: AppPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'upload', label: 'Upload Bill', icon: FilePlus2 },
  { id: 'review', label: 'Bill Review', icon: FileCheck2 },
  { id: 'dictionary', label: 'Dictionary', icon: BookOpen },
  { id: 'assistant', label: 'AI Assistant', icon: MessageSquare },
  { id: 'profile', label: 'Account', icon: User },
];

export default function App() {
  const [page, setPage] = useState<AppPage>('home');
  const [reviewTab, setReviewTab] = useState<BillWorkspaceTab>('breakdown');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth token kept strictly in React memory (never localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [bills, setBills] = useState<AnalyzedBill[]>([]);
  const [activeBill, setActiveBill] = useState<AnalyzedBill | null>(null);
  const [isAnalyzingSample, setIsAnalyzingSample] = useState(false);
  const [isSavingBill, setIsSavingBill] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const fetchUserBills = async (authToken: string) => {
    try {
      const res = await fetch('/api/bills', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as { bills?: AnalyzedBill[] };
      if (res.ok && Array.isArray(data.bills)) {
        setBills(data.bills);
        if (!activeBill && data.bills.length > 0) {
          setActiveBill(data.bills[0]);
        }
      }
    } catch {
      // Ignore transient fetch failure
    }
  };

  const handleAuthSuccess = (nextUser: UserProfile, nextToken: string) => {
    setUser(nextUser);
    setToken(nextToken);
    void fetchUserBills(nextToken);
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    setUser(null);
    setToken(null);
    setBills([]);
  };

  const handleAnalysisComplete = (bill: AnalyzedBill) => {
    setActiveBill(bill);
    setBills((prev) => {
      const exists = prev.some((b) => b.id === bill.id);
      return exists ? prev.map((b) => (b.id === bill.id ? bill : b)) : [bill, ...prev];
    });
  };

  const handleUpdateBill = (updated: AnalyzedBill) => {
    setActiveBill(updated);
    setBills((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const handleSaveBill = async (billToSave: AnalyzedBill) => {
    if (!token) return;
    setIsSavingBill(true);
    try {
      const res = await fetch('/api/bills/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bill: billToSave }),
      });
      const data = (await res.json()) as { bill?: AnalyzedBill; error?: string };
      if (res.ok && data.bill) {
        handleUpdateBill(data.bill);
      } else {
        setGlobalError(data.error || 'Could not save bill.');
      }
    } catch {
      setGlobalError('Network error saving bill.');
    } finally {
      setIsSavingBill(false);
    }
  };

  const handleDeleteBill = async (billId: string) => {
    if (!token) return;
    const res = await fetch(`/api/bills/${billId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setBills((prev) => prev.filter((b) => b.id !== billId));
      if (activeBill?.id === billId) {
        setActiveBill(null);
      }
    }
  };

  const handleClearAllBills = async () => {
    if (!token) return;
    const res = await fetch('/api/bills', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setBills([]);
      setActiveBill(null);
    }
  };

  const handleAnalyzeSample = async () => {
    setGlobalError(null);
    setIsAnalyzingSample(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/bills/analyze-sample', {
        method: 'POST',
        headers,
      });
      const data = (await res.json()) as { bill?: AnalyzedBill; error?: string };
      if (!res.ok || !data.bill) {
        throw new Error(data.error || 'Failed to analyze sample bill.');
      }
      handleAnalysisComplete(data.bill);
      setReviewTab('breakdown');
      setPage('review');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to analyze sample bill.');
    } finally {
      setIsAnalyzingSample(false);
    }
  };

  const navigate = (target: AppPage, tab?: BillWorkspaceTab) => {
    setGlobalError(null);
    if (tab) setReviewTab(tab);
    setPage(target);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (page === 'home') {
    return (
      <>
        {globalError && (
          <div className="bg-red-50 border-b border-red-200 px-6 py-2.5 text-xs text-red-800 flex items-center justify-between">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        <HomePage
          onNavigate={navigate}
          onAnalyzeSample={handleAnalyzeSample}
          isAnalyzingSample={isAnalyzingSample}
          savedBillsCount={bills.length}
          hasActiveBill={Boolean(activeBill)}
        />
      </>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === page);
  const allKnownBills = bills.length > 0 ? bills : activeBill ? [activeBill] : [];

  return (
    <div className="relative min-h-screen bg-[#f5f7f6] text-[#0b1f1d] flex">
      <BackgroundFlow variant="workspace" />
      {/* Deep Pine Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b2e2b] text-white z-20">
        <div className="px-6 py-5 border-b border-white/10">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-lg font-display font-bold tracking-tight text-white whitespace-nowrap cursor-pointer"
          >
            ClearMed
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white/15 text-white font-semibold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-emerald-300' : 'text-emerald-200/70'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs">
          <button
            type="button"
            onClick={() => navigate('profile')}
            className="w-full text-left text-emerald-100/80 hover:text-white transition-colors cursor-pointer"
          >
            {user ? (
              <div>
                <p className="font-semibold text-white truncate">{user.name}</p>
                <p className="truncate text-emerald-200/70">{user.email}</p>
              </div>
            ) : (
              <div>
                <p className="font-semibold text-white">Guest Session</p>
                <p className="text-emerald-300 hover:underline">Sign in to save history</p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-full bg-[#0b2e2b] text-white h-full flex flex-col z-50">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <span className="font-display font-bold text-white">ClearMed</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1 text-emerald-100 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-white/15 text-white font-semibold'
                        : 'text-emerald-100/80 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-10 bg-[#f5f7f6]/90 backdrop-blur border-b border-emerald-950/10 px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-700 hover:text-[#0b2e2b]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <button
                type="button"
                onClick={() => navigate('home')}
                className="hover:text-[#0b2e2b] whitespace-nowrap cursor-pointer"
              >
                ClearMed
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-[#0b1f1d] whitespace-nowrap">
                {currentNav?.label}
              </span>
            </div>

            {allKnownBills.length > 1 && (
              <select
                aria-label="Select active hospital bill"
                value={activeBill?.id || ''}
                onChange={(e) => {
                  const found = allKnownBills.find((b) => b.id === e.target.value);
                  if (found) setActiveBill(found);
                }}
                className="hidden md:block ml-3 text-xs border border-emerald-950/15 rounded-lg px-2.5 py-1.5 bg-white text-[#0b1f1d] max-w-[220px] truncate"
              >
                {allKnownBills.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.metadata.hospitalName} ({b.metadata.invoiceNumber || 'Invoice'})
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate('upload')}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Upload Bill
          </button>
        </header>

        {globalError && (
          <div className="bg-red-50 border-b border-red-200 px-6 py-3 text-xs text-red-800 flex items-center justify-between">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8">
          {page === 'dashboard' && (
            <DashboardPage
              user={user}
              bills={bills}
              activeBill={activeBill}
              onSelectBill={setActiveBill}
              onNavigate={navigate}
              onAnalyzeSample={handleAnalyzeSample}
              isAnalyzingSample={isAnalyzingSample}
            />
          )}
          {page === 'upload' && (
            <UploadBillPage
              token={token}
              onAnalysisComplete={handleAnalysisComplete}
              onAnalyzeSample={handleAnalyzeSample}
              isAnalyzingSample={isAnalyzingSample}
              onNavigate={navigate}
            />
          )}
          {page === 'review' && (
            <BillWorkspace
              bill={activeBill}
              activeTab={reviewTab}
              onTabChange={setReviewTab}
              token={token}
              user={user}
              onUpdateBill={handleUpdateBill}
              onSaveBill={handleSaveBill}
              isSaving={isSavingBill}
              onNavigate={navigate}
            />
          )}
          {page === 'dictionary' && <MedicalDictionaryPage activeBill={activeBill} />}
          {page === 'assistant' && <AssistantPage bill={activeBill} onNavigate={navigate} />}
          {page === 'profile' && (
            <ProfilePage
              user={user}
              token={token}
              savedBills={bills}
              onAuthSuccess={handleAuthSuccess}
              onLogout={() => void handleLogout()}
              onProfileUpdated={setUser}
              onSelectBill={setActiveBill}
              onDeleteBill={handleDeleteBill}
              onClearAllBills={handleClearAllBills}
              onNavigate={navigate}
            />
          )}
        </main>
      </div>
    </div>
  );
}
