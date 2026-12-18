import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Check,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { BUILTIN_TEMPLATES, buildDefaultBlocksForProblem } from '../data/templates';
import { parseJsonResponse } from '../lib/safeApi';
import {
  SLIDE_RESOLUTION_OPTIONS,
  SLIDE_SIZE_PRESETS,
  resolveSlideDimensions,
  type CustomSizeUnit,
  type SlideExportFormat,
  type SlideFormatSettings,
  type SlideResolutionScale,
  type SlideSizePresetId,
} from '../lib/slideFormat';
import { generateDeckId, uploadCustomBackgroundToStorage } from '../lib/storageService';
import type {
  OcrExtractedItem,
  PlatformPublicConfig,
  Slide,
  SlideDeck,
  TemplateId,
  UploadedProblemPhoto,
} from '../types/slide';

interface SetupWizardProps {
  user: User | null;
  platformConfig?: PlatformPublicConfig | null;
  formatSettings: SlideFormatSettings;
  onChangeFormatSettings: (next: SlideFormatSettings) => void;
  onCancel: () => void;
  onDeckGenerated: (deck: SlideDeck) => void;
}

function readFileAsOptimizedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && file.size <= 700 * 1024) {
          resolve(rawUrl);
          return;
        }
        const ratio = Math.min(1, maxDim / Math.max(width, height));
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsRawDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const SetupWizard: React.FC<SetupWizardProps> = ({
  user,
  platformConfig,
  formatSettings,
  onChangeFormatSettings,
  onCancel,
  onDeckGenerated,
}) => {
  const maxBatch = platformConfig?.maxImagesPerBatch || 15;
  const ocrPaused = Boolean(platformConfig?.maintenanceMode || platformConfig?.ocrEnabled === false);
  const resolvedDims = resolveSlideDimensions(formatSettings);

  const [deckTitle, setDeckTitle] = useState('HSC Math Lecture Slides');
  const [subject, setSubject] = useState('Higher Mathematics');
  const [languageHint, setLanguageHint] = useState('Auto (Bengali/English)');
  const [splitMode, setSplitMode] = useState<'auto' | 'per-photo'>(
    platformConfig?.defaultSplitMode || 'auto',
  );
  const [templateId, setTemplateId] = useState<TemplateId>(
    platformConfig?.defaultTemplateId || 'dark-board',
  );
  const [customBgPreview, setCustomBgPreview] = useState<string>('');
  const [customBgFile, setCustomBgFile] = useState<File | null>(null);

  const [photos, setPhotos] = useState<UploadedProblemPhoto[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const problemInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
    setProgressPercent(0);
    setStatusMessage('');
    setError(null);
  };

  const handleProblemFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);

    const allowed = Array.from(fileList).filter((f) =>
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(f.type.toLowerCase()),
    );

    if (allowed.length === 0) {
      setError('Please select PNG, JPEG, or WebP photos of math textbook problems.');
      return;
    }

    if (photos.length + allowed.length > maxBatch) {
      setError(`You can process up to ${maxBatch} problem photos per deck.`);
      return;
    }

    try {
      const loaded = await Promise.all(
        allowed.map(async (file) => ({
          id: `photo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          filename: file.name,
          dataUrl: await readFileAsOptimizedDataUrl(file),
          sizeBytes: file.size,
        })),
      );
      setPhotos((prev) => [...prev, ...loaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load selected image.');
    }
  };

  const handleCustomBackgroundChange = async (fileList: FileList | null) => {
    if (!fileList || !fileList[0]) return;
    const file = fileList[0];
    if (!file.type.startsWith('image/')) {
      setError('Custom background must be an image file (PNG, JPEG, or WebP).');
      return;
    }
    try {
      const dataUrl = await readFileAsRawDataUrl(file);
      setCustomBgPreview(dataUrl);
      setCustomBgFile(file);
      setTemplateId('custom');
      setError(null);
    } catch {
      setError('Could not load custom background image.');
    }
  };

  const movePhoto = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removePhoto = (id: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  };

  const handleGenerate = async () => {
    if (photos.length === 0) {
      setError('Please upload at least one math textbook photo to generate slides.');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setIsGenerating(true);
    setProgressPercent(4);
    setStatusMessage(
      splitMode === 'auto'
        ? 'Scanning pages & creating 1 slide per math problem...'
        : 'Extracting math equations and building slides...',
    );

    try {
      let resolvedBgUrl = customBgPreview;
      if (templateId === 'custom' && customBgFile && user?.uid) {
        setProgressPercent(8);
        const uploadRes = await uploadCustomBackgroundToStorage(user.uid, customBgFile);
        if (controller.signal.aborted) return;
        if (uploadRes.url) {
          resolvedBgUrl = uploadRes.url;
        }
      }

      const allItems: OcrExtractedItem[] = [];
      const chunkSize = 1;
      const basePercent = 12;
      const ocrSpan = 80;

      for (let i = 0; i < photos.length; i += chunkSize) {
        if (controller.signal.aborted) {
          throw new DOMException('Processing cancelled', 'AbortError');
        }
        const batch = photos.slice(i, i + chunkSize);
        const photoStart = Math.round(basePercent + (i / photos.length) * ocrSpan);
        const photoEnd = Math.round(basePercent + ((i + 1) / photos.length) * ocrSpan);

        setProgressPercent(photoStart + 2);
        setStatusMessage(
          photos.length > 1
            ? `Processing photo ${i + 1} of ${photos.length}...`
            : 'Extracting math equations & Bengali/English text...',
        );

        const ticker = window.setInterval(() => {
          setProgressPercent((prev) => {
            const cap = Math.max(photoStart + 2, photoEnd - 3);
            if (prev >= cap) return prev;
            return prev + Math.max(1, Math.ceil((cap - prev) * 0.18));
          });
        }, 380);

        try {
          const response = await fetch('/api/ocr/extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              languageHint,
              splitMode,
              images: batch.map((p) => ({
                dataUrl: p.dataUrl,
                filename: p.filename,
              })),
            }),
          });

          const payload = await parseJsonResponse<{
            error?: string;
            results?: OcrExtractedItem[];
          }>(response);

          if (!response.ok) {
            throw new Error(payload.error || 'AI extraction failed. Please try again.');
          }

          if (Array.isArray(payload.results)) {
            allItems.push(...payload.results);
          }
        } finally {
          window.clearInterval(ticker);
        }

        setProgressPercent(photoEnd);
      }

      if (controller.signal.aborted) return;
      setProgressPercent(95);
      setStatusMessage('Building crisp smart-board slides...');
      const items = allItems.slice(0, 50);
      if (items.length === 0) {
        throw new Error('No problems could be extracted from the uploaded photos.');
      }

      const failedItems = items.filter((item) => Boolean(item.error));
      if (failedItems.length === items.length) {
        throw new Error(
          failedItems[0]?.error || 'Could not extract math from the uploaded photo(s).',
        );
      }

      const failedCount = failedItems.length;
      const slides: Slide[] = items.map((item, idx) => {
        const slideContent = item.error
          ? `Could not automatically read "${item.filename}".\nNote: ${item.error}\n\nDouble-click here to type or paste the problem manually.`
          : item.content;

        return {
          id: `slide_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          title: item.title || `Problem ${idx + 1}`,
          problemNumber: item.problemNumber || `Problem ${String(idx + 1).padStart(2, '0')}`,
          subjectTag: item.subjectTag || subject || 'Mathematics',
          blocks: buildDefaultBlocksForProblem(
            item.problemNumber || `Problem ${String(idx + 1).padStart(2, '0')}`,
            item.subjectTag || subject,
            item.title,
            slideContent,
            templateId,
            item.equations,
          ),
        };
      });

      const nowIso = new Date().toISOString();
      const newDeck: SlideDeck = {
        id: generateDeckId(),
        ownerId: user?.uid || 'local-session',
        title: deckTitle.trim() || 'Untitled Math Deck',
        subject: subject.trim() || 'Mathematics',
        templateId,
        customBackgroundUrl: templateId === 'custom' ? resolvedBgUrl : undefined,
        slideCount: slides.length,
        slides,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (failedCount > 0 && failedCount < items.length) {
        setStatusMessage(
          `Created ${slides.length} slides (${failedCount} photo needed manual review).`,
        );
      }

      setProgressPercent(100);
      onDeckGenerated(newDeck);
    } catch (err) {
      if (
        (err instanceof DOMException || err instanceof Error) &&
        err.name === 'AbortError'
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to generate slides.');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsGenerating(false);
      setProgressPercent(0);
    }
  };

  return (
    <main className="max-w-7xl w-full mx-auto px-6 py-8">
      {/* Step Progress Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onCancel}
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded-lg transition-colors cursor-pointer"
            aria-label="Back to My Slides"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-display">
              Create New Slide Deck
            </h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                Step 1: Setup &amp; Upload
              </span>
              <span aria-hidden="true">→</span>
              <span>Step 2: Smart Slide Editor</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {isGenerating && (
            <button
              type="button"
              onClick={handleCancelGeneration}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/60 text-red-700 dark:text-red-400 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Cancel</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || photos.length === 0}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed tabular-nums"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Processing... {progressPercent}%</span>
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                <span>Generate Slides with AI</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isGenerating && (
        <div className="mt-6 p-4 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/70 space-y-2.5">
          <div className="flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-700 dark:text-indigo-400 shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {statusMessage || 'Extracting math equations and building slides...'}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="font-bold text-indigo-700 dark:text-indigo-400 tabular-nums">
                {progressPercent}%
              </span>
              <button
                type="button"
                onClick={handleCancelGeneration}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
          <div
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Slide generation progress"
            className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
          >
            <div
              className="h-full bg-indigo-700 dark:bg-indigo-500 rounded-full transition-all duration-300 ease-out"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {ocrPaused && (
        <div className="mt-6 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>
            {platformConfig?.maintenanceMode
              ? platformConfig.maintenanceMessage
              : 'AI textbook extraction is currently paused by the administrator.'}
          </span>
        </div>
      )}

      {error && (
        <div className="mt-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-start gap-3 text-sm text-red-800 dark:text-red-200">
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* 2-Column Wizard */}
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Panel: Slide Design / Template */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-display">
              1. Slide Design &amp; Deck Details
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Choose a high-contrast 16:9 smart-board theme or upload your institution template.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Deck Title
              </label>
              <input
                type="text"
                value={deckTitle}
                onChange={(e) => setDeckTitle(e.target.value)}
                maxLength={140}
                placeholder="e.g., Integration Lecture 04"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subject / Topic
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={70}
                placeholder="e.g., HSC Higher Math"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Web Slide Size & Resolution */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Web Slide Size &amp; Resolution
              </span>
              <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-400 tabular-nums">
                {resolvedDims.sizeLabel} · {resolvedDims.outputPixelWidth}×
                {resolvedDims.outputPixelHeight} px
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SLIDE_SIZE_PRESETS.map((preset) => {
                const active = formatSettings.sizePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onChangeFormatSettings({
                        ...formatSettings,
                        sizePreset: preset.id as SlideSizePresetId,
                      })
                    }
                    className={`px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-indigo-700 dark:border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-700 dark:ring-indigo-500'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/60 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-xs font-semibold whitespace-nowrap">
                      {preset.shortLabel}
                    </div>
                    <div className="text-[11px] opacity-75 tabular-nums truncate">
                      {preset.detail}
                    </div>
                  </button>
                );
              })}
            </div>

            {formatSettings.sizePreset === 'custom' && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Width
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={10000}
                    value={formatSettings.customWidth}
                    onChange={(e) =>
                      onChangeFormatSettings({
                        ...formatSettings,
                        customWidth: Math.max(10, Number(e.target.value) || 101),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Height
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={10000}
                    value={formatSettings.customHeight}
                    onChange={(e) =>
                      onChangeFormatSettings({
                        ...formatSettings,
                        customHeight: Math.max(10, Number(e.target.value) || 56),
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Unit
                  </label>
                  <select
                    value={formatSettings.customUnit}
                    onChange={(e) =>
                      onChangeFormatSettings({
                        ...formatSettings,
                        customUnit: e.target.value as CustomSizeUnit,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="cm">cm</option>
                    <option value="px">px</option>
                    <option value="pt">pt</option>
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Export Resolution
                </label>
                <select
                  value={formatSettings.resolutionScale}
                  onChange={(e) =>
                    onChangeFormatSettings({
                      ...formatSettings,
                      resolutionScale: Number(e.target.value) as SlideResolutionScale,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {SLIDE_RESOLUTION_OPTIONS.map((opt) => (
                    <option key={opt.scale} value={opt.scale}>
                      {opt.label} · {opt.badgeText}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Clarity Mode
                </label>
                <select
                  value={formatSettings.exportFormat}
                  onChange={(e) =>
                    onChangeFormatSettings({
                      ...formatSettings,
                      exportFormat: e.target.value as SlideExportFormat,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="png">Lossless PNG (Zero Pixelation)</option>
                  <option value="jpeg">High-Quality JPEG (Smaller PDF)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Built-in Templates */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Built-in Smart-Board Templates
            </span>
            <div className="space-y-2.5">
              {BUILTIN_TEMPLATES.map((tpl) => {
                const selected = templateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplateId(tpl.id)}
                    className={`w-full flex items-center gap-3.5 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-indigo-700 dark:border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/40 ring-1 ring-indigo-700 dark:ring-indigo-500'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/60'
                    }`}
                  >
                    {/* Miniature 16:9 Template Swatch */}
                    <div
                      className="w-24 aspect-video rounded-lg border border-slate-300/60 dark:border-slate-700 shrink-0 relative overflow-hidden p-2 flex flex-col justify-between"
                      style={{ background: tpl.backgroundCss }}
                    >
                      <div
                        className="h-1.5 w-10 rounded-full"
                        style={{ backgroundColor: tpl.defaultHeadingColor }}
                      />
                      <div className="space-y-1">
                        <div
                          className="h-1 w-14 rounded-full opacity-80"
                          style={{ backgroundColor: tpl.defaultTextColor }}
                        />
                        <div
                          className="h-1 w-10 rounded-full opacity-60"
                          style={{ backgroundColor: tpl.defaultTextColor }}
                        />
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {tpl.name}
                        </span>
                        {selected && (
                          <Check className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {tpl.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom 16:9 Background Upload */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Or Upload Custom 16:9 Slide Background
            </span>
            <input
              ref={bgInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleCustomBackgroundChange(e.target.files)}
            />
            <button
              type="button"
              onClick={() => bgInputRef.current?.click()}
              className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-dashed transition-colors cursor-pointer ${
                templateId === 'custom' && customBgPreview
                  ? 'border-indigo-700 dark:border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30'
                  : 'border-slate-300 dark:border-slate-700 hover:border-indigo-500 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {customBgPreview ? (
                  <img
                    src={customBgPreview}
                    alt="Custom background preview"
                    className="w-16 aspect-video rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                    <ImagePlus className="w-5 h-5" />
                  </div>
                )}
                <div className="text-left min-w-0">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {customBgPreview ? 'Custom 16:9 Background Active' : 'Upload Institution Template'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    PNG or JPG (1920×1080 recommended)
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 shrink-0">
                Choose File
              </span>
            </button>
          </div>
        </section>

        {/* Right Panel: Upload Math Problems */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-display">
                2. Upload Textbook Pages or Problem Photos
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Upload a full textbook page with multiple math problems — AI automatically builds 1
                dedicated slide for each math problem.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                value={splitMode}
                onChange={(e) => setSplitMode(e.target.value as 'auto' | 'per-photo')}
                aria-label="Slide Splitting Mode"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="auto">1 Slide per Math Problem (Auto)</option>
                <option value="per-photo">1 Slide per Photo</option>
              </select>

              <select
                value={languageHint}
                onChange={(e) => setLanguageHint(e.target.value)}
                aria-label="OCR Language Preference"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Auto (Bengali/English)">Auto (Bengali &amp; English)</option>
                <option value="Bengali + Math">Bengali + LaTeX Math</option>
                <option value="English + Math">English + LaTeX Math</option>
              </select>
            </div>
          </div>

          {/* Drag-and-Drop Dropzone */}
          <input
            ref={problemInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleProblemFiles(e.target.files)}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOver(false);
              void handleProblemFiles(e.dataTransfer.files);
            }}
            onClick={() => problemInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                problemInputRef.current?.click();
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors cursor-pointer ${
              isDraggingOver
                ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40'
                : 'border-slate-300 dark:border-slate-700 hover:border-indigo-500 hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-400 flex items-center justify-center mx-auto">
              <Upload className="w-6 h-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Drop textbook problem photos here, or click to browse
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Supports Calculus, Matrices, Trigonometry, Vectors &amp; Bengali/English HSC text
              (PNG, JPG, WebP)
            </p>
          </div>

          {/* Uploaded Photo Queue */}
          {photos.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold tabular-nums">
                  {photos.length} {photos.length === 1 ? 'problem photo' : 'problem photos'} queued
                </span>
                <button
                  type="button"
                  onClick={() => setPhotos([])}
                  className="text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 font-medium cursor-pointer"
                >
                  Clear all
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto thin-scroll pr-1">
                {photos.map((photo, idx) => (
                  <div
                    key={photo.id}
                    className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl"
                  >
                    <img
                      src={photo.dataUrl}
                      alt={photo.filename}
                      className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        Slide {idx + 1} · {photo.filename}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {Math.max(1, Math.round(photo.sizeBytes / 1024))} KB
                      </p>
                    </div>
                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => movePhoto(idx, -1)}
                        disabled={idx === 0}
                        title="Move earlier"
                        className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePhoto(idx, 1)}
                        disabled={idx === photos.length - 1}
                        title="Move later"
                        className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePhoto(photo.id)}
                      title="Remove photo"
                      className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Generate CTA inside Panel for convenience */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {splitMode === 'auto'
                ? 'Every math problem found on a page gets its own 16:9 slide'
                : 'Each uploaded photo becomes one 16:9 slide'}
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {isGenerating && (
                <button
                  type="button"
                  onClick={handleCancelGeneration}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/60 text-red-700 dark:text-red-400 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>Cancel</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating || photos.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed tabular-nums"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Processing... {progressPercent}%</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>Generate Slides with AI</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};
