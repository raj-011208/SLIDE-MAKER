import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AuthModal } from './components/AuthModal';
import { AdminPanel } from './components/AdminPanel';
import { Dashboard } from './components/Dashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type AppView } from './components/Header';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SetupWizard } from './components/SetupWizard';
import { SlideEditor } from './components/SlideEditor';
import { createSampleDemoDeck } from './data/templates';
import { auth, resendVerificationEmail, signOutTeacher } from './lib/firebase';
import { generateDeckPdf, triggerBlobDownload } from './lib/pdfExport';
import {
  deleteDeckFromFirestore,
  ensureUserProfile,
  fetchUserDecks,
  saveDeckToFirestore,
  uploadPdfToStorage,
} from './lib/storageService';
import type { PlatformPublicConfig, SlideDeck } from './types/slide';

const LOCAL_DECKS_KEY = 'slide_maker_local_decks_v1';
const THEME_STORAGE_KEY = 'slide_maker_theme';

function loadInitialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

function loadLocalDecks(): SlideDeck[] {
  try {
    const raw = localStorage.getItem(LOCAL_DECKS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SlideDeck[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed local storage
  }
  return [createSampleDemoDeck('local-demo')];
}

function saveLocalDecks(decks: SlideDeck[]) {
  try {
    // Strip data: backgrounds if huge? Keep compact local cache for immediate exploration
    localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks.slice(0, 15)));
  } catch {
    // Ignore storage quota errors
  }
}

function AppContent() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [decks, setDecks] = useState<SlideDeck[]>(() => loadLocalDecks());
  const [loadingDecks, setLoadingDecks] = useState(false);

  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [draftDeck, setDraftDeck] = useState<SlideDeck | null>(null);

  const [savingDeck, setSavingDeck] = useState(false);
  const [saveStatusMessage, setSaveStatusMessage] = useState<string | null>(null);
  const [exportingDeckId, setExportingDeckId] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [toastError, setToastError] = useState<string | null>(null);
  const [platformConfig, setPlatformConfig] = useState<PlatformPublicConfig | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadInitialTheme());

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = theme;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#11172b' : '#ffffff');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const fetchPlatformConfig = async () => {
    try {
      const res = await fetch('/api/platform-config');
      if (res.ok) {
        const data = (await res.json()) as { config?: PlatformPublicConfig };
        if (data.config) setPlatformConfig(data.config);
      }
    } catch {
      // Ignore transient network errors on startup
    }
  };

  useEffect(() => {
    void fetchPlatformConfig();
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load Firestore decks once authenticated
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      setDecks(loadLocalDecks());
      setLoadingDecks(false);
      return;
    }

    let cancelled = false;
    const syncAccount = async () => {
      setLoadingDecks(true);
      try {
        if (user.emailVerified) {
          await ensureUserProfile(user);
        }
        const remoteDecks = await fetchUserDecks(user.uid);
        if (cancelled) return;

        if (remoteDecks.length === 0) {
          // Include sample demo deck so teacher can immediately test editor + math keyboard
          setDecks([createSampleDemoDeck(user.uid)]);
        } else {
          setDecks(remoteDecks);
        }
      } catch (err) {
        if (!cancelled) {
          setDecks(loadLocalDecks());
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Could not fetch cloud decks:', msg);
        }
      } finally {
        if (!cancelled) setLoadingDecks(false);
      }
    };

    void syncAccount();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const activeDeck = draftDeck || decks.find((d) => d.id === activeDeckId) || null;

  const handleOpenDeck = (deck: SlideDeck) => {
    setActiveDeckId(deck.id);
    setDraftDeck(deck);
    setSaveStatusMessage(null);
    setActiveView('editor');
  };

  const handleDeckGenerated = (newDeck: SlideDeck) => {
    setDecks((prev) => {
      const updated = [newDeck, ...prev];
      if (!user) saveLocalDecks(updated);
      return updated;
    });
    setActiveDeckId(newDeck.id);
    setDraftDeck(newDeck);
    setActiveView('editor');

    // Auto-save to Firestore if user is verified
    if (user?.emailVerified) {
      void handleSaveDeck(newDeck);
    }
  };

  const handleChangeDeck = (updated: SlideDeck) => {
    setDraftDeck(updated);
    setSaveStatusMessage(null);
    setDecks((prev) => {
      const next = prev.map((d) => (d.id === updated.id ? updated : d));
      if (!user) saveLocalDecks(next);
      return next;
    });
  };

  const handleSaveDeck = async (deckToSave: SlideDeck) => {
    setToastError(null);
    if (!user) {
      saveLocalDecks(
        decks.some((d) => d.id === deckToSave.id)
          ? decks.map((d) => (d.id === deckToSave.id ? deckToSave : d))
          : [deckToSave, ...decks],
      );
      setAuthModalOpen(true);
      setSaveStatusMessage('Saved locally. Sign in to sync to your cloud account.');
      return;
    }

    if (!user.emailVerified) {
      setToastError(
        'Please verify your email address (check your inbox or Dashboard banner) before saving to Firestore.',
      );
      return;
    }

    setSavingDeck(true);
    setSaveStatusMessage(null);
    try {
      const saved = await saveDeckToFirestore(deckToSave, user.uid);

      setDraftDeck(saved);
      setActiveDeckId(saved.id);
      setDecks((prev) => {
        const withoutOld = prev.filter((d) => d.id !== deckToSave.id && d.id !== saved.id);
        return [saved, ...withoutOld];
      });
      setSaveStatusMessage('Saved to your account');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save deck to Firestore.';
      setToastError(msg);
    } finally {
      setSavingDeck(false);
    }
  };

  const handleDownloadPdf = async (deckToExport: SlideDeck) => {
    setToastError(null);
    setExportingDeckId(deckToExport.id);
    setExportProgress({ current: 1, total: deckToExport.slides.length });
    try {
      const { blob, filename } = await generateDeckPdf(
        deckToExport,
        (prog) => {
          setExportProgress(prog);
        },
        platformConfig
          ? {
              quality: platformConfig.pdfQuality,
              pixelRatio: platformConfig.pdfPixelRatio,
            }
          : undefined,
      );
      triggerBlobDownload(blob, filename);

      // Archive generated PDF to Firebase Storage in background without blocking download
      if (user?.emailVerified && !deckToExport.id.startsWith('demo_')) {
        void uploadPdfToStorage(user.uid, deckToExport.id, blob).then(({ url }) => {
          if (url) {
            void saveDeckToFirestore({ ...deckToExport, pdfUrl: url }, user.uid).catch(() => {});
          }
        });
      }
    } catch (err) {
      setToastError(
        err instanceof Error ? err.message : 'PDF export encountered an error. Please try again.',
      );
    } finally {
      setExportingDeckId(null);
      setExportProgress(null);
    }
  };

  const handleDeleteDeck = async (deck: SlideDeck) => {
    setToastError(null);
    if (user?.emailVerified && !deck.id.startsWith('demo_')) {
      try {
        await deleteDeckFromFirestore(deck.id);
      } catch (err) {
        setToastError(err instanceof Error ? err.message : 'Could not delete deck.');
        return;
      }
    }
    setDecks((prev) => {
      const next = prev.filter((d) => d.id !== deck.id);
      if (!user) saveLocalDecks(next);
      return next;
    });
    if (activeDeckId === deck.id) {
      setActiveDeckId(null);
      setDraftDeck(null);
      setActiveView('dashboard');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <Header
        activeView={activeView}
        hasActiveDeck={Boolean(activeDeck)}
        user={user}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onNavigate={(view) => {
          if (view === 'editor' && !activeDeck && decks[0]) {
            handleOpenDeck(decks[0]);
            return;
          }
          setActiveView(view);
        }}
        onCreateNew={() => setActiveView('setup')}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={() => void signOutTeacher()}
      />

      {toastError && (
        <div className="bg-red-50 border-b border-red-200 dark:bg-red-950/70 dark:border-red-900 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-red-800 dark:text-red-200">
          <span className="truncate">{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError(null)}
            className="font-semibold underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeView === 'dashboard' && (
        <Dashboard
          decks={
            !user && platformConfig?.allowGuestDemo === false
              ? decks.filter((d) => !d.isDemo)
              : decks
          }
          loading={loadingDecks}
          user={user}
          exportingDeckId={exportingDeckId}
          platformConfig={platformConfig}
          onCreateNew={() => setActiveView('setup')}
          onEditDeck={handleOpenDeck}
          onDownloadPdf={(d) => void handleDownloadPdf(d)}
          onDeleteDeck={(d) => void handleDeleteDeck(d)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onResendVerification={resendVerificationEmail}
        />
      )}

      {activeView === 'setup' && (
        <SetupWizard
          user={user}
          platformConfig={platformConfig}
          onCancel={() => setActiveView('dashboard')}
          onDeckGenerated={handleDeckGenerated}
        />
      )}

      {activeView === 'editor' && activeDeck && (
        <SlideEditor
          deck={activeDeck}
          user={user}
          saving={savingDeck}
          exporting={exportingDeckId === activeDeck.id}
          exportProgress={exportProgress}
          saveStatusMessage={saveStatusMessage}
          platformConfig={platformConfig}
          onBack={() => setActiveView('dashboard')}
          onChangeDeck={handleChangeDeck}
          onSaveDeck={handleSaveDeck}
          onDownloadPdf={handleDownloadPdf}
        />
      )}

      {activeView === 'admin' && (
        <AdminPanel
          user={user}
          adminToken={adminToken}
          localDecks={decks}
          onSetAdminToken={setAdminToken}
          onConfigUpdated={() => void fetchPlatformConfig()}
          onOpenDeck={handleOpenDeck}
          onDownloadPdf={(d) => void handleDownloadPdf(d)}
          onDeleteLocalDeck={(d) => void handleDeleteDeck(d)}
          onRestoreDemoDeck={() => {
            const sample = createSampleDemoDeck(user?.uid || 'local-demo');
            setDecks((prev) => {
              const withoutDemo = prev.filter((d) => !d.isDemo);
              const next = [sample, ...withoutDemo];
              if (!user) saveLocalDecks(next);
              return next;
            });
          }}
          onOpenAuth={() => setAuthModalOpen(true)}
          onBack={() => setActiveView('dashboard')}
        />
      )}

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
