import React from 'react';
import { createRoot } from 'react-dom/client';
import { getFontEmbedCSS, toJpeg, toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { SlideSurface } from '../components/SlideSurface';
import {
  DEFAULT_SLIDE_FORMAT_SETTINGS,
  loadDeckSlideFormatSettings,
  resolveSlideDimensions,
  sanitizeSlideFormatSettings,
  type SlideExportFormat,
  type SlideFormatSettings,
  type SlideResolutionScale,
} from './slideFormat';
import type { SlideDeck } from '../types/slide';

export interface PdfExportProgress {
  current: number;
  total: number;
  percent: number;
}

// Cache embedded @font-face CSS (KaTeX + Google Fonts) across slides & exports
let cachedFontEmbedCss: string | null = null;

function waitTwoFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export interface PdfExportOptions {
  formatSettings?: Partial<SlideFormatSettings>;
  quality?: number;
  pixelRatio?: SlideResolutionScale;
  exportFormat?: SlideExportFormat;
}

function buildEffectiveSettings(
  deckId: string,
  options?: PdfExportOptions,
): SlideFormatSettings {
  const saved = loadDeckSlideFormatSettings(deckId);
  return sanitizeSlideFormatSettings({
    ...DEFAULT_SLIDE_FORMAT_SETTINGS,
    ...saved,
    ...(options?.formatSettings || {}),
    ...(options?.pixelRatio ? { resolutionScale: options.pixelRatio } : {}),
    ...(options?.exportFormat ? { exportFormat: options.exportFormat } : {}),
    ...(typeof options?.quality === 'number' ? { jpegQuality: options.quality } : {}),
  });
}

function safeFileSlug(title?: string): string {
  const slug = (title || 'slide-maker-deck')
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'slide-maker-deck';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Export cancelled by user.', 'AbortError');
  }
}

/**
 * Renders a single slide stage off-screen and captures crisp PNG or JPEG data URL.
 */
async function renderSlideToDataUrl(
  deck: SlideDeck,
  slideIndex: number,
  settings: SlideFormatSettings,
  onStepPercent?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal);
  const dims = resolveSlideDimensions(settings);
  const slide = deck.slides[slideIndex];
  if (!slide) {
    throw new Error(`Slide ${slideIndex + 1} does not exist.`);
  }

  onStepPercent?.(15);
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  throwIfAborted(signal);

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = `${dims.stageWidth}px`;
  host.style.height = `${dims.stageHeight}px`;
  host.style.overflow = 'hidden';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    root.render(
      React.createElement(SlideSurface, {
        slide,
        templateId: deck.templateId,
        customBackgroundUrl: deck.customBackgroundUrl,
        slideIndex,
        totalSlides: deck.slides.length,
        stageWidth: dims.stageWidth,
        stageHeight: dims.stageHeight,
        interactive: false,
      }),
    );

    await waitTwoFrames();
    throwIfAborted(signal);
    onStepPercent?.(45);

    const target = host.firstElementChild as HTMLElement | null;
    if (!target) {
      throw new Error(`Slide ${slideIndex + 1} failed to mount for export.`);
    }

    if (cachedFontEmbedCss === null) {
      try {
        cachedFontEmbedCss = await getFontEmbedCSS(target);
      } catch {
        cachedFontEmbedCss = '';
      }
    }
    throwIfAborted(signal);

    onStepPercent?.(65);
    const commonOpts = {
      width: dims.stageWidth,
      height: dims.stageHeight,
      pixelRatio: settings.resolutionScale,
      fontEmbedCSS: cachedFontEmbedCss || undefined,
    };

    const dataUrl =
      settings.exportFormat === 'jpeg'
        ? await toJpeg(target, { ...commonOpts, quality: settings.jpegQuality })
        : await toPng(target, commonOpts);

    throwIfAborted(signal);
    onStepPercent?.(95);
    return dataUrl;
  } finally {
    root.unmount();
    host.remove();
  }
}

/**
 * Exports a single slide as a lossless high-resolution PNG image (up to 6K 5760px wide).
 */
export async function exportSingleSlidePng(
  deck: SlideDeck,
  slideIndex: number,
  options?: PdfExportOptions,
  onProgress?: (progress: PdfExportProgress) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  throwIfAborted(signal);
  const settings = buildEffectiveSettings(deck.id, {
    ...options,
    exportFormat: 'png',
  });
  const dataUrl = await renderSlideToDataUrl(
    deck,
    slideIndex,
    settings,
    (percent) => {
      onProgress?.({ current: 1, total: 1, percent });
    },
    signal,
  );
  throwIfAborted(signal);
  const res = await fetch(dataUrl, { signal });
  const blob = await res.blob();
  throwIfAborted(signal);
  onProgress?.({ current: 1, total: 1, percent: 100 });
  const dims = resolveSlideDimensions(settings);
  const sizeTag = dims.sizePreset === '101x56' ? '101x56' : `${dims.outputPixelWidth}x${dims.outputPixelHeight}`;
  const filename = `${safeFileSlug(deck.title)}-slide-${slideIndex + 1}-${sizeTag}.png`;
  return { blob, filename };
}

/**
 * Razor-sharp, lossless PNG / high-res PDF exporter supporting custom board sizes (101x56, 16:9, 4:3, A4, Custom).
 */
export async function generateDeckPdf(
  deck: SlideDeck,
  onProgress?: (progress: PdfExportProgress) => void,
  options?: PdfExportOptions,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  throwIfAborted(signal);
  const slides = deck.slides;
  if (!slides.length) {
    throw new Error('Cannot export an empty slide deck.');
  }

  onProgress?.({ current: 1, total: slides.length, percent: 5 });

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  throwIfAborted(signal);

  const settings = buildEffectiveSettings(deck.id, options);
  const dims = resolveSlideDimensions(settings);
  const orientation: 'landscape' | 'portrait' =
    dims.pdfWidth >= dims.pdfHeight ? 'landscape' : 'portrait';

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = `${dims.stageWidth}px`;
  host.style.height = `${dims.stageHeight}px`;
  host.style.overflow = 'hidden';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  const root = createRoot(host);
  const pdf = new jsPDF({
    orientation,
    unit: dims.pdfUnit,
    format: [dims.pdfWidth, dims.pdfHeight],
    hotfixes: dims.pdfUnit === 'px' ? ['px_scaling'] : undefined,
    compress: false,
  });

  const imgFormat = settings.exportFormat === 'jpeg' ? 'JPEG' : 'PNG';
  const imgCompression = settings.exportFormat === 'jpeg' ? 'SLOW' : 'NONE';

  try {
    for (let i = 0; i < slides.length; i++) {
      throwIfAborted(signal);
      const basePercent = Math.round((i / slides.length) * 95);
      onProgress?.({
        current: i + 1,
        total: slides.length,
        percent: Math.max(5, basePercent + Math.round(25 / slides.length)),
      });

      root.render(
        React.createElement(SlideSurface, {
          slide: slides[i],
          templateId: deck.templateId,
          customBackgroundUrl: deck.customBackgroundUrl,
          slideIndex: i,
          totalSlides: slides.length,
          stageWidth: dims.stageWidth,
          stageHeight: dims.stageHeight,
          interactive: false,
        }),
      );

      await waitTwoFrames();
      throwIfAborted(signal);

      const target = host.firstElementChild as HTMLElement | null;
      if (!target) {
        throw new Error(`Slide ${i + 1} failed to mount for PDF export.`);
      }

      if (cachedFontEmbedCss === null) {
        try {
          cachedFontEmbedCss = await getFontEmbedCSS(target);
        } catch {
          cachedFontEmbedCss = '';
        }
      }
      throwIfAborted(signal);

      onProgress?.({
        current: i + 1,
        total: slides.length,
        percent: Math.max(10, basePercent + Math.round(55 / slides.length)),
      });

      const captureOpts = {
        width: dims.stageWidth,
        height: dims.stageHeight,
        pixelRatio: settings.resolutionScale,
        fontEmbedCSS: cachedFontEmbedCss || undefined,
      };

      const dataUrl =
        settings.exportFormat === 'jpeg'
          ? await toJpeg(target, { ...captureOpts, quality: settings.jpegQuality })
          : await toPng(target, captureOpts);

      throwIfAborted(signal);

      if (i > 0) {
        pdf.addPage([dims.pdfWidth, dims.pdfHeight], orientation);
      }
      pdf.addImage(
        dataUrl,
        imgFormat,
        0,
        0,
        dims.pdfWidth,
        dims.pdfHeight,
        undefined,
        imgCompression,
      );

      onProgress?.({
        current: i + 1,
        total: slides.length,
        percent: Math.min(98, Math.round(((i + 1) / slides.length) * 96)),
      });
    }

    throwIfAborted(signal);
    onProgress?.({ current: slides.length, total: slides.length, percent: 100 });
    const blob = pdf.output('blob');
    const filename = `${safeFileSlug(deck.title)}.pdf`;

    return { blob, filename };
  } finally {
    root.unmount();
    host.remove();
  }
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
