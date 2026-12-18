import React, { useState } from 'react';
import {
  Download,
  Edit3,
  Plus,
  Trash2,
  Loader2,
  BookOpen,
  Cloud,
  RefreshCw,
  Megaphone,
  AlertTriangle,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { loadDeckSlideFormatSettings, resolveSlideDimensions } from '../lib/slideFormat';
import { SlideThumbnail } from './SlideThumbnail';
import type { PlatformPublicConfig, SlideDeck } from '../types/slide';

interface DashboardProps {
  decks: SlideDeck[];
  loading: boolean;
  user: User | null;
  exportingDeckId: string | null;
  exportProgress?: { current: number; total: number; percent?: number } | null;
  platformConfig?: PlatformPublicConfig | null;
  onCreateNew: () => void;
  onEditDeck: (deck: SlideDeck) => void;
  onDownloadPdf: (deck: SlideDeck) => void;
  onCancelExport?: () => void;
  onDeleteDeck: (deck: SlideDeck) => void;
  onOpenAuth: () => void;
  onResendVerification: () => Promise<void>;
}

function formatDate(iso?: string): string {
  if (!iso) return 'Just now';
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Recent';
  }
}

export const Dashboard: React.FC<DashboardProps> = ({
  decks,
  loading,
  user,
  exportingDeckId,
  exportProgress,
  platformConfig,
  onCreateNew,
  onEditDeck,
  onDownloadPdf,
  onCancelExport,
  onDeleteDeck,
  onOpenAuth,
  onResendVerification,
}) => {
  const [verificationSent, setVerificationSent] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const handleResend = async () => {
    await onResendVerification();
    setVerificationSent(true);
  };

  return (
    <main className="max-w-7xl w-full mx-auto px-6 py-10">
      {/* Top Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 pb-8 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight font-display">
            My Slides
          </h1>
          <p className="mt-1.5 text-base text-slate-600 dark:text-slate-400 max-w-2xl">
            Turn textbook math photos into crisp 16:9 smart-board presentations with Bengali &amp;
            English OCR and vector-sharp KaTeX typography.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Deck</span>
        </button>
      </div>

      {/* Admin Maintenance Notice */}
      {platformConfig?.maintenanceMode && (
        <div className="mt-6 flex items-start gap-3 px-5 py-4 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>{platformConfig.maintenanceMessage}</span>
        </div>
      )}

      {/* Admin Announcement Banner */}
      {platformConfig?.announcementBanner && !bannerDismissed && (
        <div
          className={`mt-6 flex items-center justify-between gap-4 px-5 py-3.5 rounded-xl border text-sm ${
            platformConfig.announcementTone === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : platformConfig.announcementTone === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Megaphone className="w-4 h-4 shrink-0" />
            <span className="font-medium">{platformConfig.announcementBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss announcement"
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Account Sync Guidance Banner */}
      {!user && (
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="flex items-start sm:items-center gap-3">
            <Cloud className="w-5 h-5 text-indigo-700 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Exploring with the sample HSC demo deck. Sign in with Google or Email to save decks
              to your teacher account across devices.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2 text-sm font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign In to Sync
          </button>
        </div>
      )}

      {user && !user.emailVerified && (
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl">
          <p className="text-sm text-amber-900 dark:text-amber-200">
            Please verify your email address ({user.email}) to unlock cloud saving in Firestore.
          </p>
          <button
            type="button"
            onClick={handleResend}
            disabled={verificationSent}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-900 dark:text-amber-100 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{verificationSent ? 'Verification Sent' : 'Resend Verification'}</span>
          </button>
        </div>
      )}

      {/* Deck Grid */}
      {loading ? (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-slate-100 dark:bg-slate-800" />
              <div className="p-5 space-y-3">
                <div className="h-5 bg-slate-100 dark:bg-slate-800 rounded w-3/4" />
                <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : decks.length === 0 ? (
        <div className="mt-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-slate-100">
            No slide decks yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Upload photos of math textbook problems to automatically extract Bengali/English text
            and LaTeX equations into a ready-to-present 16:9 deck.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Your First Deck</span>
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {decks.map((deck) => {
            const firstSlide = deck.slides[0];
            const isExporting = exportingDeckId === deck.id;
            const exportPercent =
              isExporting && exportProgress
                ? Math.min(
                    100,
                    Math.max(
                      0,
                      exportProgress.percent ??
                        Math.round(
                          (exportProgress.current / Math.max(1, exportProgress.total)) * 100,
                        ),
                    ),
                  )
                : 0;
            const deckSettings = loadDeckSlideFormatSettings(deck.id);
            const deckDims = resolveSlideDimensions(deckSettings);

            return (
              <article
                key={deck.id}
                className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl overflow-hidden flex flex-col transition-colors"
              >
                {/* Live Scaled Thumbnail */}
                <button
                  type="button"
                  onClick={() => onEditDeck(deck)}
                  className="relative w-full text-left border-b border-slate-200 dark:border-slate-800 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
                >
                  {firstSlide ? (
                    <SlideThumbnail
                      slide={firstSlide}
                      templateId={deck.templateId}
                      customBackgroundUrl={deck.customBackgroundUrl}
                      slideIndex={0}
                      totalSlides={deck.slides.length}
                      stageWidth={deckDims.stageWidth}
                      stageHeight={deckDims.stageHeight}
                    />
                  ) : (
                    <div className="aspect-video bg-slate-900" />
                  )}
                  {isExporting && (
                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-slate-900/60">
                      <div
                        className="h-full bg-indigo-500 transition-all duration-200"
                        style={{ width: `${exportPercent}%` }}
                      />
                    </div>
                  )}
                </button>

                {/* Deck Info & Actions */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 line-clamp-1 font-display">
                      {deck.title}
                    </h2>
                    {/* Clean unboxed typographic metadata */}
                    <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {deck.slides.length} {deck.slides.length === 1 ? 'slide' : 'slides'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {deckDims.sizePreset === '101x56'
                          ? '101×56'
                          : deckDims.sizePreset === '1280x720'
                            ? '1280×720 pt'
                            : deckDims.sizeLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(deck.updatedAt || deck.createdAt)}</span>
                      {deck.isDemo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-indigo-700 dark:text-indigo-400 font-medium">
                            Sample Demo
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onEditDeck(deck)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDownloadPdf(deck)}
                      disabled={isExporting}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 tabular-nums"
                    >
                      {isExporting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>{isExporting ? `Exporting ${exportPercent}%` : 'Download PDF'}</span>
                    </button>

                    {isExporting && onCancelExport && (
                      <button
                        type="button"
                        onClick={onCancelExport}
                        title="Cancel export"
                        aria-label={`Cancel PDF export for ${deck.title}`}
                        className="inline-flex items-center gap-1 px-2.5 py-2 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/60 text-red-700 dark:text-red-400 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}

                    {!isExporting && !deck.isDemo && (
                      <button
                        type="button"
                        onClick={() => onDeleteDeck(deck)}
                        title="Delete deck"
                        aria-label={`Delete ${deck.title}`}
                        className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};
