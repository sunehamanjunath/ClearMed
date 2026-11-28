import React, { useState } from 'react';
import { LogOut, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import type { AnalyzedBill, AppPage, BillWorkspaceTab, UserProfile } from '../types.ts';
import { formatCurrency, formatShortDate } from '../utils/format.ts';

interface ProfilePageProps {
  user: UserProfile | null;
  token: string | null;
  savedBills: AnalyzedBill[];
  onAuthSuccess: (user: UserProfile, token: string) => void;
  onLogout: () => void;
  onProfileUpdated: (user: UserProfile) => void;
  onSelectBill: (bill: AnalyzedBill) => void;
  onDeleteBill: (billId: string) => Promise<void>;
  onClearAllBills: () => Promise<void>;
  onNavigate: (page: AppPage, tab?: BillWorkspaceTab) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  token,
  savedBills,
  onAuthSuccess,
  onLogout,
  onProfileUpdated,
  onSelectBill,
  onDeleteBill,
  onClearAllBills,
  onNavigate,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || '');
  const [consentSaveHistory, setConsentSaveHistory] = useState(user?.consentSaveHistory ?? true);
  const [maskPatientId, setMaskPatientId] = useState(user?.maskPatientIdInExports ?? false);
  const [avatarError, setAvatarError] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setIsSubmitting(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        authMode === 'register'
          ? { name, email, password, phone, city }
          : { email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        user?: UserProfile;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || 'Authentication failed.');
      }
      setName(data.user.name);
      setPhone(data.user.phone);
      setCity(data.user.city);
      setConsentSaveHistory(data.user.consentSaveHistory);
      setMaskPatientId(data.user.maskPatientIdInExports);
      setPassword('');
      onAuthSuccess(data.user, data.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setProfileMsg(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name,
          phone,
          city,
          consentSaveHistory,
          maskPatientIdInExports: maskPatientId,
        }),
      });
      const data = (await res.json()) as { user?: UserProfile; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Could not save settings.');
      }
      onProfileUpdated(data.user);
      setProfileMsg('Preferences updated.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-md mx-auto bg-white border border-emerald-950/10 rounded-2xl p-8 space-y-6 mt-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0b1f1d]">Patient Account</h1>
          <p className="text-sm text-slate-600 mt-1">
            Sign in or create an account to save analyzed hospital bills and privacy settings.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setAuthMode('register');
              setAuthError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              authMode === 'register' ? 'bg-white text-[#0b1f1d] shadow-sm' : 'text-slate-600'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('login');
              setAuthError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              authMode === 'login' ? 'bg-white text-[#0b1f1d] shadow-sm' : 'text-slate-600'
            }`}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
          {authMode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ananya Deshmukh"
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {authError && <p className="text-xs text-red-700">{authError}</p>}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSubmitting
              ? 'Please wait...'
              : authMode === 'register'
                ? 'Create Account'
                : 'Sign In'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full overflow-hidden border border-emerald-950/10 bg-slate-100 shrink-0">
            {!avatarError ? (
              <img
                src="/src/assets/images/patient_profile_avatar_1795880076191.jpg"
                alt={user.name}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#0b2e2b] font-bold text-lg">
                {user.name.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0b1f1d]">{user.name}</h1>
            <p className="text-xs text-slate-500">
              {user.email} · Joined {formatShortDate(user.createdAt)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg self-start cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="lg:col-span-5 bg-white border border-emerald-950/10 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-teal-700" />
            <h2 className="font-display text-base font-semibold text-[#0b1f1d]">
              Details &amp; Privacy
            </h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={consentSaveHistory}
                onChange={(e) => setConsentSaveHistory(e.target.checked)}
                className="mt-0.5 accent-teal-700"
              />
              <span>Save analyzed hospital bills to my private account history</span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={maskPatientId}
                onChange={(e) => setMaskPatientId(e.target.checked)}
                className="mt-0.5 accent-teal-700"
              />
              <span>Mask patient ID digits in exported PDF reports</span>
            </label>
          </div>

          {profileMsg && (
            <p className="text-xs text-teal-800 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              {profileMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors cursor-pointer"
          >
            {isSubmitting ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-emerald-950/10 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-emerald-950/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#0b1f1d]">
              Saved Bills ({savedBills.length})
            </h2>
            {savedBills.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearAllBills()}
                className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>

          {savedBills.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No saved bills yet.</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {savedBills.map((b) => (
                <li
                  key={b.id}
                  className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBill(b);
                        onNavigate('review', 'breakdown');
                      }}
                      className="text-sm font-semibold text-[#0b1f1d] hover:text-teal-800 text-left truncate block cursor-pointer"
                    >
                      {b.metadata.hospitalName}
                    </button>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      {b.metadata.invoiceNumber || 'Invoice'} · {formatShortDate(b.createdAt)} ·{' '}
                      {formatCurrency(b.metadata.statedTotal, b.metadata.currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteBill(b.id)}
                    aria-label="Delete saved bill"
                    className="p-2 text-slate-400 hover:text-red-700 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
