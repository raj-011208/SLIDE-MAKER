import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSliders,
  KeyRound,
  Layers,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Sigma,
  Star,
  Trash2,
  Unlock,
  Users,
  Wrench,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { MathRichText } from '../lib/mathRenderer';
import { parseJsonResponse } from '../lib/safeApi';
import {
  checkIsFirebaseAdmin,
  deleteDeckFromFirestore,
  fetchAllDecksAdmin,
  fetchAllUsersAdmin,
  fetchAuditLogsAdmin,
  fetchDelegatedAdmins,
  grantAdminRole,
  revokeAdminRole,
  toggleDeckFeaturedAdmin,
  updateUserProfileAdmin,
  writeAuditLogAdmin,
} from '../lib/storageService';
import type {
  AdminOverviewResponse,
  AdminPlatformConfig,
  AdminUserRecord,
  AuditLogRecord,
  CustomSymbolPreset,
  SlideDeck,
  UserProfile,
} from '../types/slide';

type AdminTab =
  | 'overview'
  | 'engine'
  | 'presets'
  | 'decks'
  | 'users'
  | 'announcements'
  | 'security';

interface AdminPanelProps {
  user: User | null;
  adminToken: string | null;
  localDecks: SlideDeck[];
  onSetAdminToken: (token: string | null) => void;
  onConfigUpdated: () => void;
  onOpenDeck: (deck: SlideDeck) => void;
  onDownloadPdf: (deck: SlideDeck) => void;
  onDeleteLocalDeck: (deck: SlideDeck) => void;
  onRestoreDemoDeck: () => void;
  onOpenAuth: () => void;
  onBack: () => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ${sec % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  user,
  adminToken,
  localDecks,
  onSetAdminToken,
  onConfigUpdated,
  onOpenDeck,
  onDownloadPdf,
  onDeleteLocalDeck,
  onRestoreDemoDeck,
  onOpenAuth,
  onBack,
}) => {
  const [authStatusLoading, setAuthStatusLoading] = useState(true);
  const [authMode, setAuthMode] = useState<'env' | 'claimed' | 'unclaimed'>('unclaimed');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [draftConfig, setDraftConfig] = useState<AdminPlatformConfig | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Gemini health test state
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    model?: string;
    latencyMs?: number;
    sampleOutput?: string;
    error?: string;
  } | null>(null);

  // Presets editor state
  const [newExamRef, setNewExamRef] = useState('');
  const [newSymLabel, setNewSymLabel] = useState('');
  const [newSymLatex, setNewSymLatex] = useState('');
  const [newSymTitle, setNewSymTitle] = useState('');

  // Passcode rotation state
  const [curPasscode, setCurPasscode] = useState('');
  const [nextPasscode, setNextPasscode] = useState('');

  // Cloud Firestore Admin state
  const [isFirebaseAdmin, setIsFirebaseAdmin] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudDecks, setCloudDecks] = useState<SlideDeck[]>([]);
  const [cloudUsers, setCloudUsers] = useState<UserProfile[]>([]);
  const [delegatedAdmins, setDelegatedAdmins] = useState<AdminUserRecord[]>([]);
  const [cloudAuditLogs, setCloudAuditLogs] = useState<AuditLogRecord[]>([]);
  const [deckSearch, setDeckSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [editingInstitutionUid, setEditingInstitutionUid] = useState<string | null>(null);
  const [institutionDraft, setInstitutionDraft] = useState('');

  // Check admin lock/claim status on mount
  const checkAdminStatus = useCallback(async () => {
    setAuthStatusLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
      const res = await fetch('/api/admin/status', { headers });
      const data = await parseJsonResponse<{
        mode: 'env' | 'claimed' | 'unclaimed';
        authenticated: boolean;
      }>(res);
      setAuthMode(data.mode);
      if (adminToken && !data.authenticated) {
        onSetAdminToken(null);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Could not reach admin authentication service.',
      );
    } finally {
      setAuthStatusLoading(false);
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    void checkAdminStatus();
  }, [checkAdminStatus]);

  // Check Firebase Admin capability when user changes
  useEffect(() => {
    let cancelled = false;
    void checkIsFirebaseAdmin(user).then((ok) => {
      if (!cancelled) setIsFirebaseAdmin(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const loadOverview = useCallback(async () => {
    if (!adminToken) return;
    setLoadingOverview(true);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        setAuthError('Admin session expired. Please enter your passcode again.');
        return;
      }
      const data = await parseJsonResponse<AdminOverviewResponse>(res);
      setOverview(data);
      setDraftConfig(data.config);
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load admin overview.',
      });
    } finally {
      setLoadingOverview(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadCloudData = useCallback(async () => {
    if (!isFirebaseAdmin) return;
    setCloudLoading(true);
    setCloudError(null);
    try {
      const [usersList, decksList, adminsList, logsList] = await Promise.all([
        fetchAllUsersAdmin(),
        fetchAllDecksAdmin(),
        fetchDelegatedAdmins(),
        fetchAuditLogsAdmin(),
      ]);
      setCloudUsers(usersList);
      setCloudDecks(decksList);
      setDelegatedAdmins(adminsList);
      setCloudAuditLogs(logsList);
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Could not load cloud admin collections.');
    } finally {
      setCloudLoading(false);
    }
  }, [isFirebaseAdmin]);

  useEffect(() => {
    if (adminToken) {
      void loadOverview();
    }
  }, [adminToken, loadOverview]);

  useEffect(() => {
    if (adminToken && isFirebaseAdmin) {
      void loadCloudData();
    }
  }, [adminToken, isFirebaseAdmin, loadCloudData]);

  const handleClaimOrUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authMode === 'unclaimed') {
      if (passcodeInput.trim().length < 4) {
        setAuthError('Passcode must be at least 4 characters.');
        return;
      }
      if (passcodeInput !== confirmPasscodeInput) {
        setAuthError('Passcodes do not match.');
        return;
      }
    }

    setAuthBusy(true);
    try {
      const endpoint = authMode === 'unclaimed' ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      const payload = await parseJsonResponse<{
        token?: string;
        mode?: 'env' | 'claimed';
        error?: string;
      }>(res);
      if (!res.ok || !payload.token) {
        throw new Error(payload.error || 'Authentication failed.');
      }
      if (payload.mode) setAuthMode(payload.mode);
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      onSetAdminToken(payload.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to authenticate.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLockSession = async () => {
    if (adminToken) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    onSetAdminToken(null);
    setOverview(null);
  };

  const saveConfigPatch = async (patch: Partial<AdminPlatformConfig>, notice = 'Settings saved.') => {
    if (!adminToken) return;
    setSavingConfig(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/admin/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(patch),
      });
      const data = await parseJsonResponse<{ config?: AdminPlatformConfig; error?: string }>(res);
      if (!res.ok || !data.config) {
        throw new Error(data.error || 'Could not save settings.');
      }
      setDraftConfig(data.config);
      setOverview((prev) => (prev ? { ...prev, config: data.config! } : prev));
      onConfigUpdated();
      setBannerMessage({ type: 'success', text: notice });
      if (user && isFirebaseAdmin) {
        void writeAuditLogAdmin(user, 'CONFIG_UPDATED', notice);
      }
      void loadOverview();
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update configuration.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const savePresets = async (
    examReferences: string[],
    customSymbols: CustomSymbolPreset[],
    notice = 'Presets updated.',
  ) => {
    if (!adminToken) return;
    setSavingConfig(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/admin/presets', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ examReferences, customSymbols }),
      });
      const data = await parseJsonResponse<{ config?: AdminPlatformConfig; error?: string }>(res);
      if (!res.ok || !data.config) {
        throw new Error(data.error || 'Failed to save presets.');
      }
      setDraftConfig(data.config);
      onConfigUpdated();
      setBannerMessage({ type: 'success', text: notice });
      void loadOverview();
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update presets.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleResetConfig = async () => {
    if (!adminToken) return;
    setSavingConfig(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/admin/reset-config', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await parseJsonResponse<{ config?: AdminPlatformConfig; error?: string }>(res);
      if (!res.ok || !data.config) {
        throw new Error(data.error || 'Failed to reset settings.');
      }
      setDraftConfig(data.config);
      onConfigUpdated();
      setBannerMessage({ type: 'success', text: 'All engine settings and presets restored to defaults.' });
      void loadOverview();
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Reset failed.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestAi = async () => {
    if (!adminToken) return;
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await fetch('/api/admin/test-ocr', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await parseJsonResponse<{
        ok: boolean;
        model?: string;
        latencyMs?: number;
        sampleOutput?: string;
        error?: string;
      }>(res);
      setAiTestResult(data);
      void loadOverview();
    } catch (err) {
      setAiTestResult({
        ok: false,
        error: err instanceof Error ? err.message : 'Network error running health test.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBannerMessage(null);
    try {
      const res = await fetch('/api/admin/change-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ currentPasscode: curPasscode, newPasscode: nextPasscode }),
      });
      const data = await parseJsonResponse<{ ok?: boolean; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not update passcode.');
      setCurPasscode('');
      setNextPasscode('');
      setBannerMessage({ type: 'success', text: 'Admin passcode updated for this server session.' });
      void loadOverview();
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to change passcode.',
      });
    }
  };

  const combinedDecks = useMemo(() => {
    if (!isFirebaseAdmin) return localDecks;
    const map = new Map<string, SlideDeck>();
    for (const d of cloudDecks) map.set(d.id, d);
    for (const d of localDecks) {
      if (!map.has(d.id)) map.set(d.id, d);
    }
    return Array.from(map.values());
  }, [cloudDecks, localDecks, isFirebaseAdmin]);

  const filteredDecks = useMemo(() => {
    const q = deckSearch.trim().toLowerCase();
    if (!q) return combinedDecks;
    return combinedDecks.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.subject.toLowerCase().includes(q) ||
        d.ownerId.toLowerCase().includes(q),
    );
  }, [combinedDecks, deckSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return cloudUsers;
    return cloudUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.institution || '').toLowerCase().includes(q),
    );
  }, [cloudUsers, userSearch]);

  const totalSlidesCount = useMemo(
    () => combinedDecks.reduce((acc, d) => acc + (d.slides?.length || d.slideCount || 0), 0),
    [combinedDecks],
  );

  // -------------------------------------------------------------------------
  // Gate Screen: First-Run Claim or Passcode Unlock
  // -------------------------------------------------------------------------
  if (authStatusLoading) {
    return (
      <main className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Checking admin access status...
          </p>
        </div>
      </main>
    );
  }

  if (!adminToken) {
    const isClaim = authMode === 'unclaimed';
    return (
      <main className="max-w-md mx-auto px-6 py-16">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Slides</span>
        </button>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-7">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
            {isClaim ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>

          <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-slate-100 font-display">
            {isClaim ? 'Setup Admin Passcode' : 'Admin Panel Access'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {isClaim
              ? 'No server ADMIN_PASSCODE secret is configured yet. Set and claim your admin passcode to unlock the console.'
              : 'Enter the administrator passcode to manage AI OCR settings, math presets, decks, and teacher accounts.'}
          </p>

          {authError && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleClaimOrUnlock} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-passcode-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {isClaim ? 'Create Admin Passcode' : 'Admin Passcode'}
              </label>
              <div className="relative">
                <input
                  id="admin-passcode-input"
                  type={showPasscode ? 'text' : 'password'}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Enter passcode"
                  autoComplete="off"
                  required
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isClaim && (
              <div>
                <label
                  htmlFor="admin-passcode-confirm"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Confirm Passcode
                </label>
                <input
                  id="admin-passcode-confirm"
                  type={showPasscode ? 'text' : 'password'}
                  value={confirmPasscodeInput}
                  onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                  placeholder="Re-enter passcode"
                  autoComplete="off"
                  required
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-60"
            >
              <Unlock className="w-4 h-4" />
              <span>
                {authBusy
                  ? 'Verifying...'
                  : isClaim
                    ? 'Claim & Open Admin Panel'
                    : 'Unlock Admin Panel'}
              </span>
            </button>
          </form>
        </section>
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Unlocked Admin Console (SaaS Sidebar + Viewport)
  // -------------------------------------------------------------------------
  const navItems: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview & Metrics', icon: Activity },
    { id: 'engine', label: 'AI & OCR Controls', icon: Cpu },
    { id: 'presets', label: 'Math & Exam Presets', icon: Sigma },
    { id: 'decks', label: 'Decks & PDF Export', icon: Layers },
    { id: 'users', label: 'Teachers & Roles', icon: Users },
    { id: 'announcements', label: 'Notices & Demo', icon: Megaphone },
    { id: 'security', label: 'Security & Audit Log', icon: Shield },
  ];

  return (
    <div className="flex-1 flex flex-col lg:flex-row max-w-[1440px] w-full mx-auto">
      {/* Left Sidebar Navigation (240px) */}
      <aside className="w-full lg:w-64 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-4 shrink-0 flex flex-col justify-between gap-6">
        <div className="space-y-1">
          <div className="px-3 pb-3 mb-2 border-b border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              SLIDE MAKER / Admin Console
            </p>
            <h1 className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 font-display">
              Control Center
            </h1>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <button
            type="button"
            onClick={() => {
              void loadOverview();
              if (isFirebaseAdmin) void loadCloudData();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview || cloudLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLockSession()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Admin Session</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 p-6 lg:p-8 space-y-6">
        {/* Top Action Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-display">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Changes to AI settings, announcements, PDF defaults, and math presets apply across the app immediately.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Exit Admin</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLockSession()}
              className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>
        </div>

        {bannerMessage && (
          <div
            className={`px-4 py-3 rounded-xl border text-sm flex items-center justify-between gap-4 ${
              bannerMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {bannerMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              )}
              <span>{bannerMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-xs font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW & LIVE METRICS */}
        {activeTab === 'overview' && overview && draftConfig && (
          <div className="space-y-6">
            {/* 6-Metric Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Decks</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {combinedDecks.length}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Slides</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {totalSlidesCount}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">OCR Batches</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {overview.metrics.totalRequests}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Problems Extracted</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {overview.metrics.totalProblemsExtracted}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Avg OCR Latency</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {overview.metrics.avgLatencyMs}ms
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Uptime</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  {formatUptime(overview.uptimeSeconds)}
                </p>
              </div>
            </div>

            {/* Quick System Switches + Gemini Health Check */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Quick Operational Toggles
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    Model: {draftConfig.ocrModel}
                  </span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        AI Textbook OCR
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Allow teachers to extract math problems from photos
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void saveConfigPatch(
                          { ocrEnabled: !draftConfig.ocrEnabled },
                          `AI OCR ${!draftConfig.ocrEnabled ? 'enabled' : 'paused'}.`,
                        )
                      }
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        draftConfig.ocrEnabled
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {draftConfig.ocrEnabled ? 'Enabled' : 'Paused'}
                    </button>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        Maintenance Mode
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Show maintenance banner and pause new OCR jobs
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void saveConfigPatch(
                          { maintenanceMode: !draftConfig.maintenanceMode },
                          `Maintenance mode ${!draftConfig.maintenanceMode ? 'activated' : 'cleared'}.`,
                        )
                      }
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        draftConfig.maintenanceMode
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      {draftConfig.maintenanceMode ? 'Active' : 'Normal'}
                    </button>
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        Cloud Admin Access
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isFirebaseAdmin
                          ? `Verified Firestore Admin (${user?.email})`
                          : 'Sign in with Google admin email to moderate all cloud teachers & decks'}
                      </p>
                    </div>
                    {!isFirebaseAdmin && (
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="px-3.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Sign In
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Gemini AI Diagnostics
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      API Key: {overview.geminiConfigured ? 'Configured on server' : 'Missing GEMINI_API_KEY'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTestAi()}
                    disabled={testingAi}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>{testingAi ? 'Testing...' : 'Test AI Engine'}</span>
                  </button>
                </div>

                {aiTestResult ? (
                  <div
                    className={`p-3.5 rounded-lg border text-xs space-y-1 ${
                      aiTestResult.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                        : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                    }`}
                  >
                    <p className="font-semibold">
                      {aiTestResult.ok
                        ? `Connected (${aiTestResult.model} · ${aiTestResult.latencyMs}ms)`
                        : `Check failed (${aiTestResult.error})`}
                    </p>
                    {aiTestResult.sampleOutput && (
                      <p className="font-mono text-[11px] opacity-90">{aiTestResult.sampleOutput}</p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Run a live ping against the active Gemini model to verify API connectivity and response speed.
                  </p>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  <span>Success Rate: {overview.metrics.successRate}%</span>
                  <span>Images Processed: {overview.metrics.totalImagesProcessed}</span>
                </div>
              </section>
            </div>

            {/* Recent OCR Extraction Jobs */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Recent AI Extraction Jobs
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {overview.recentJobs.length} recorded
                </span>
              </div>

              {overview.recentJobs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No OCR extractions have run since the server started. Upload a textbook page in New Deck to see live timing and split counts here.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Time</th>
                        <th className="px-4 py-2.5 font-semibold">Split Mode</th>
                        <th className="px-4 py-2.5 font-semibold">Model</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Photos</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Slides Created</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Latency</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {overview.recentJobs.map((job) => (
                        <tr key={job.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {formatDateTime(job.timestamp)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200">
                            {job.splitMode}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                            {job.modelUsed}
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-800 dark:text-slate-200">
                            {job.imageCount}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {job.problemsExtracted}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">
                            {job.durationMs}ms
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`font-semibold ${
                                job.status === 'success'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : job.status === 'partial'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {job.status === 'success'
                                ? 'Success'
                                : job.status === 'partial'
                                  ? 'Partial'
                                  : 'Error'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: AI & OCR CONTROLS */}
        {activeTab === 'engine' && draftConfig && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 max-w-4xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Primary Gemini OCR Model
                </label>
                <select
                  value={draftConfig.ocrModel}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      ocrModel: e.target.value as AdminPlatformConfig['ocrModel'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  <option value="auto">Auto (gemini-4-hydrogen with Flash Lite fallback)</option>
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Highest Math Accuracy)</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fastest)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  AI Reasoning Depth
                </label>
                <select
                  value={draftConfig.thinkingLevel}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      thinkingLevel: e.target.value as AdminPlatformConfig['thinkingLevel'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  <option value="minimal">Minimal (Ultra-fast OCR)</option>
                  <option value="low">Low (Balanced speed &amp; LaTeX precision)</option>
                  <option value="medium">Medium (Complex multi-column pages)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Max Photos per Upload Batch (1–20)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={draftConfig.maxImagesPerBatch}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      maxImagesPerBatch: Number(e.target.value) || 1,
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Max Problems Split per Page (1–30)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={draftConfig.maxProblemsPerPage}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      maxProblemsPerPage: Number(e.target.value) || 1,
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Default Slide Splitting Mode
                </label>
                <select
                  value={draftConfig.defaultSplitMode}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      defaultSplitMode: e.target.value as 'auto' | 'per-photo',
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  <option value="auto">1 Slide per Math Problem (Auto)</option>
                  <option value="per-photo">1 Slide per Photo</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Default Smart-Board Theme
                </label>
                <select
                  value={draftConfig.defaultTemplateId}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      defaultTemplateId: e.target.value as AdminPlatformConfig['defaultTemplateId'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  <option value="dark-board">Dark Board Mode</option>
                  <option value="classic-chalkboard">Classic White Chalkboard</option>
                  <option value="modern-academic">Modern Academic</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Custom AI OCR Instructions Addendum (Optional)
              </label>
              <textarea
                rows={3}
                maxLength={1200}
                value={draftConfig.customSystemPromptNote}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, customSystemPromptNote: e.target.value })
                }
                placeholder="e.g., Always keep Bengali board abbreviations in brackets and add an extra blank line before display integrals."
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Appended to the server OCR prompt for all teachers when extracting textbook problems.
              </p>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void handleResetConfig()}
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void saveConfigPatch(
                    {
                      ocrModel: draftConfig.ocrModel,
                      thinkingLevel: draftConfig.thinkingLevel,
                      maxImagesPerBatch: draftConfig.maxImagesPerBatch,
                      maxProblemsPerPage: draftConfig.maxProblemsPerPage,
                      defaultSplitMode: draftConfig.defaultSplitMode,
                      defaultTemplateId: draftConfig.defaultTemplateId,
                      customSystemPromptNote: draftConfig.customSystemPromptNote,
                    },
                    'AI & OCR engine settings saved.',
                  )
                }
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{savingConfig ? 'Saving...' : 'Save Engine Settings'}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: MATH & EXAM PRESETS */}
        {activeTab === 'presets' && draftConfig && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Board & University Quick Reference Tags */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Board &amp; University Quick Reference Tags
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Teachers can insert these 1-click reference tags beside any problem from the Slide Editor toolbar.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newExamRef}
                  onChange={(e) => setNewExamRef(e.target.value)}
                  maxLength={50}
                  placeholder="e.g., [ঢা. বো. ২৪] or [BUET '23-24]"
                  className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newExamRef.trim();
                    if (!clean || draftConfig.examReferences.includes(clean)) return;
                    const updated = [...draftConfig.examReferences, clean];
                    setNewExamRef('');
                    void savePresets(updated, draftConfig.customSymbols, `Added reference "${clean}".`);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Tag</span>
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-80 overflow-y-auto thin-scroll">
                {draftConfig.examReferences.map((tag) => (
                  <div key={tag} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{tag}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = draftConfig.examReferences.filter((t) => t !== tag);
                        void savePresets(updated, draftConfig.customSymbols, `Removed "${tag}".`);
                      }}
                      className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 rounded cursor-pointer"
                      title={`Remove ${tag}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Custom LaTeX Formula Presets */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Custom LaTeX Formula Presets
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add frequently used HSC or admission formulas to the &ldquo;Exam Refs &amp; Presets&rdquo; tab in Math Symbol Keyboard.
                </p>
              </div>

              <div className="space-y-3 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={newSymLabel}
                    onChange={(e) => setNewSymLabel(e.target.value)}
                    maxLength={35}
                    placeholder="Short Label (e.g., Taylor Series)"
                    className="px-3 py-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <input
                    type="text"
                    value={newSymTitle}
                    onChange={(e) => setNewSymTitle(e.target.value)}
                    maxLength={70}
                    placeholder="Tooltip Description (Optional)"
                    className="px-3 py-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>
                <input
                  type="text"
                  value={newSymLatex}
                  onChange={(e) => setNewSymLatex(e.target.value)}
                  maxLength={350}
                  placeholder="LaTeX formula e.g., \\int_{0}^{\\pi/2} \\sin^n x \\, dx"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                {newSymLatex.trim() && (
                  <div className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 overflow-x-auto">
                    <MathRichText content={newSymLatex} mode="equation" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!newSymLabel.trim() || !newSymLatex.trim()) return;
                    const created: CustomSymbolPreset = {
                      id: `sym_${Date.now().toString(36)}`,
                      label: newSymLabel.trim(),
                      previewLatex: newSymLatex.trim(),
                      insertLatex: newSymLatex.trim(),
                      title: newSymTitle.trim() || newSymLabel.trim(),
                    };
                    const updated = [...draftConfig.customSymbols, created];
                    setNewSymLabel('');
                    setNewSymLatex('');
                    setNewSymTitle('');
                    void savePresets(
                      draftConfig.examReferences,
                      updated,
                      `Added preset "${created.label}".`,
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Formula Preset</span>
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-72 overflow-y-auto thin-scroll">
                {draftConfig.customSymbols.map((sym) => (
                  <div
                    key={sym.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">{sym.label}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {sym.insertLatex}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = draftConfig.customSymbols.filter((s) => s.id !== sym.id);
                        void savePresets(
                          draftConfig.examReferences,
                          updated,
                          `Removed "${sym.label}".`,
                        );
                      }}
                      className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 rounded cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: DECKS & PDF EXPORT SETTINGS */}
        {activeTab === 'decks' && draftConfig && (
          <div className="space-y-6">
            {/* Global PDF Export Configuration */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Global PDF Export Resolution
                  </label>
                  <select
                    value={draftConfig.pdfPixelRatio}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        pdfPixelRatio: Number(e.target.value) as 1 | 1.5 | 2 | 3,
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={1}>Standard 1080p (Fastest download)</option>
                    <option value={1.5}>Crisp QHD 2880×1620</option>
                    <option value={2}>Ultra 4K 3840×2160 (Recommended)</option>
                    <option value={3}>Studio Max 6K 5760×3240 (Sharpest Print)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    JPEG Compression Quality ({Math.round(draftConfig.pdfQuality * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.75}
                    max={0.98}
                    step={0.01}
                    value={draftConfig.pdfQuality}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, pdfQuality: Number(e.target.value) })
                    }
                    className="w-full mt-2 accent-indigo-700 dark:accent-indigo-500"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  void saveConfigPatch(
                    {
                      pdfPixelRatio: draftConfig.pdfPixelRatio,
                      pdfQuality: draftConfig.pdfQuality,
                    },
                    'PDF export preferences updated.',
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSliders className="w-3.5 h-3.5" />
                <span>Apply PDF Settings</span>
              </button>
            </section>

            {/* All Slide Decks Table */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {isFirebaseAdmin ? 'All Cloud & Session Decks' : 'Local Session Decks'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Showing {filteredDecks.length} of {combinedDecks.length} decks
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={deckSearch}
                    onChange={(e) => setDeckSearch(e.target.value)}
                    placeholder="Search title, subject, owner..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>
              </div>

              {cloudError && (
                <div className="m-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
                  {cloudError}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Deck Title</th>
                      <th className="px-4 py-2.5 font-semibold">Subject</th>
                      <th className="px-4 py-2.5 font-semibold">Theme</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Slides</th>
                      <th className="px-4 py-2.5 font-semibold">Updated</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {filteredDecks.map((deck) => {
                      const isCloud = !deck.id.startsWith('demo_') && deck.ownerId !== 'local-session' && deck.ownerId !== 'local-demo';
                      return (
                        <tr key={deck.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100 max-w-[260px] truncate">
                            {deck.title}
                            {deck.featured && (
                              <span className="ml-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                Featured
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                            {deck.subject || '—'}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                            {deck.templateId}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-slate-100">
                            {deck.slides?.length || deck.slideCount}
                          </td>
                          <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {formatDateTime(deck.updatedAt || deck.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {isFirebaseAdmin && isCloud && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await toggleDeckFeaturedAdmin(deck.id, !deck.featured);
                                    if (user) {
                                      void writeAuditLogAdmin(
                                        user,
                                        'DECK_FEATURE_TOGGLED',
                                        `${!deck.featured ? 'Featured' : 'Unfeatured'} deck "${deck.title}"`,
                                        deck.id,
                                      );
                                    }
                                    void loadCloudData();
                                  }}
                                  title={deck.featured ? 'Unfeature deck' : 'Feature deck'}
                                  className={`p-1.5 rounded-lg cursor-pointer ${
                                    deck.featured
                                      ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60'
                                      : 'text-slate-400 dark:text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenDeck(deck)}
                                title="Open in Slide Editor"
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDownloadPdf(deck)}
                                title="Export PDF"
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              {!deck.isDemo && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (isFirebaseAdmin && isCloud) {
                                      await deleteDeckFromFirestore(deck.id);
                                      if (user) {
                                        void writeAuditLogAdmin(
                                          user,
                                          'DECK_DELETED',
                                          `Deleted deck "${deck.title}"`,
                                          deck.id,
                                        );
                                      }
                                      void loadCloudData();
                                    } else {
                                      onDeleteLocalDeck(deck);
                                    }
                                  }}
                                  title="Delete deck"
                                  className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: TEACHERS & ROLE ACCESS CONTROL */}
        {activeTab === 'users' && (
          <div className="space-y-6">
            {!isFirebaseAdmin ? (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center max-w-xl mx-auto space-y-3">
                <Users className="w-8 h-8 text-indigo-700 dark:text-indigo-400 mx-auto" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Sign In as Cloud Admin to Manage Teachers
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  To inspect registered teacher accounts, update institutions, suspend accounts, or grant delegated admin permissions in Firestore, sign in with your verified admin account ({' '}
                  <span className="font-mono">mdrazzak131979@gmail.com</span>).
                </p>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  <span>Sign In with Google</span>
                </button>
              </section>
            ) : (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Registered Teachers
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {cloudUsers.length} teacher profiles · {delegatedAdmins.length} delegated admins
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, email, institution..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Teacher</th>
                        <th className="px-4 py-2.5 font-semibold">Email</th>
                        <th className="px-4 py-2.5 font-semibold">Institution</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                        <th className="px-4 py-2.5 font-semibold">Role</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredUsers.map((u) => {
                        const isPrimaryAdmin = u.email === 'mdrazzak131979@gmail.com';
                        const hasAdminDoc = delegatedAdmins.some((a) => a.uid === u.uid);
                        const isAdminUser = isPrimaryAdmin || hasAdminDoc;
                        const suspended = u.status === 'suspended';

                        return (
                          <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                              {u.displayName}
                            </td>
                            <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                              {u.email}
                            </td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                              {editingInstitutionUid === u.uid ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={institutionDraft}
                                    onChange={(e) => setInstitutionDraft(e.target.value)}
                                    className="px-2 py-1 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded w-36"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await updateUserProfileAdmin(u.uid, {
                                        institution: institutionDraft,
                                      });
                                      setEditingInstitutionUid(null);
                                      void loadCloudData();
                                    }}
                                    className="px-2 py-1 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white rounded text-[11px] font-semibold cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingInstitutionUid(u.uid);
                                    setInstitutionDraft(u.institution || '');
                                  }}
                                  className="text-left hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                                >
                                  {u.institution || 'Click to set'}
                                </button>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`font-semibold ${
                                  suspended
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {suspended ? 'Suspended' : 'Active'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                              {isAdminUser ? 'Admin' : 'Teacher'}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-2">
                                {!isPrimaryAdmin && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const nextStatus = suspended ? 'active' : 'suspended';
                                      await updateUserProfileAdmin(u.uid, { status: nextStatus });
                                      if (user) {
                                        void writeAuditLogAdmin(
                                          user,
                                          'USER_STATUS_CHANGED',
                                          `Set ${u.email} status to ${nextStatus}`,
                                          u.uid,
                                        );
                                      }
                                      void loadCloudData();
                                    }}
                                    className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    {suspended ? 'Activate' : 'Suspend'}
                                  </button>
                                )}

                                {!isPrimaryAdmin && user && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (hasAdminDoc) {
                                        await revokeAdminRole(u.uid);
                                        void writeAuditLogAdmin(
                                          user,
                                          'ADMIN_REVOKED',
                                          `Revoked admin access from ${u.email}`,
                                          u.uid,
                                        );
                                      } else {
                                        await grantAdminRole(u.uid, u.email, user.uid);
                                        void writeAuditLogAdmin(
                                          user,
                                          'ADMIN_GRANTED',
                                          `Granted admin access to ${u.email}`,
                                          u.uid,
                                        );
                                      }
                                      void loadCloudData();
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 rounded-lg font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>{hasAdminDoc ? 'Revoke Admin' : 'Make Admin'}</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 6: PLATFORM ANNOUNCEMENTS & DEMO CONTROLS */}
        {activeTab === 'announcements' && draftConfig && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 max-w-3xl">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Teacher Dashboard Announcement Banner
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={draftConfig.announcementBanner}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, announcementBanner: e.target.value })
                  }
                  placeholder="Leave empty to hide banner, e.g., HSC 2026 Exam Reference presets updated!"
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Banner Tone
                  </label>
                  <select
                    value={draftConfig.announcementTone}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        announcementTone: e.target.value as 'info' | 'warning' | 'success',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="info">Information (Indigo)</option>
                    <option value="success">Release / Positive (Emerald)</option>
                    <option value="warning">Important Notice (Amber)</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer py-2">
                    <input
                      type="checkbox"
                      checked={draftConfig.allowGuestDemo}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, allowGuestDemo: e.target.checked })
                      }
                      className="w-4 h-4 accent-indigo-700 dark:accent-indigo-500 rounded"
                    />
                    <span>Show Starter Sample Deck for Guests</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Maintenance Mode Message
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={draftConfig.maintenanceMessage}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, maintenanceMessage: e.target.value })
                  }
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  onRestoreDemoDeck();
                  setBannerMessage({
                    type: 'success',
                    text: 'Starter HSC Higher Math sample deck restored to My Slides.',
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Restore Starter Sample Deck</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void saveConfigPatch(
                    {
                      announcementBanner: draftConfig.announcementBanner,
                      announcementTone: draftConfig.announcementTone,
                      maintenanceMessage: draftConfig.maintenanceMessage,
                      allowGuestDemo: draftConfig.allowGuestDemo,
                    },
                    'Platform notice & demo settings updated.',
                  )
                }
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>Save Notice Settings</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 7: SECURITY & AUDIT LOG */}
        {activeTab === 'security' && overview && (
          <div className="space-y-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Admin Passcode &amp; Session
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {overview.envPasscodeManaged
                    ? 'Passcode is currently enforced via the ADMIN_PASSCODE environment secret.'
                    : 'Passcode is hashed with scrypt in server memory. Set ADMIN_PASSCODE in Settings > Secrets for persistent cloud deploys.'}
                </p>
              </div>

              {!overview.envPasscodeManaged && (
                <form onSubmit={handleChangePasscode} className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <input
                    type="password"
                    value={curPasscode}
                    onChange={(e) => setCurPasscode(e.target.value)}
                    placeholder="Current passcode"
                    required
                    className="px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                  <input
                    type="password"
                    value={nextPasscode}
                    onChange={(e) => setNextPasscode(e.target.value)}
                    placeholder="New passcode (4+ chars)"
                    minLength={4}
                    required
                    className="px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Rotate Passcode
                  </button>
                </form>
              )}
            </section>

            {/* Audit Trail */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Admin Activity &amp; Audit Trail
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {overview.auditLogs.length + cloudAuditLogs.length} events
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto thin-scroll">
                {cloudAuditLogs.map((log) => (
                  <div key={log.id} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {log.action}{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">· Cloud</span>
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400">{log.summary}</p>
                    </div>
                    <span className="text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
                {overview.auditLogs.map((log) => (
                  <div key={log.id} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {log.action}{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">· Server</span>
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400">{log.summary}</p>
                    </div>
                    <span className="text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap tabular-nums">
                      {formatDateTime(log.timestamp)}
                    </span>
                  </div>
                ))}
                {overview.auditLogs.length === 0 && cloudAuditLogs.length === 0 && (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No admin audit events recorded yet.
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
