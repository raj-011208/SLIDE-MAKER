import React from 'react';
import { createRoot } from 'react-dom/client';
import { getFontEmbedCSS, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { SlideSurface } from '../components/SlideSurface';
import type { SlideDeck } from '../types/slide';

export interface PdfExportProgress {
  current: number;
  total: number;
}

// Cache embedded @font-face CSS (KaTeX + Google Fonts) across slides & exports
let cachedFontEmbedCss: string | null = null;

function waitTwoFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export interface PdfExportOptions {
  quality?: number;
  pixelRatio?: 1 | 1.5 | 2;
}

/**
 * Fast, razor-sharp 16:9 widescreen PDF exporter (1920x1080 stage).
 */
export async function generateDeckPdf(
  deck: SlideDeck,
  onProgress?: (progress: PdfExportProgress) => void,
  options?: PdfExportOptions,
): Promise<{ blob: Blob; filename: string }> {
  const slides = deck.slides;
  if (!slides.length) {
    throw new Error('Cannot export an empty slide deck.');
  }

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = '1920px';
  host.style.height = '1080px';
  host.style.overflow = 'hidden';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  const root = createRoot(host);
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'px',
    format: [1920, 1080],
    hotfixes: ['px_scaling'],
    compress: false,
  });

  try {
    for (let i = 0; i < slides.length; i++) {
      onProgress?.({ current: i + 1, total: slides.length });

      root.render(
        React.createElement(SlideSurface, {
          slide: slides[i],
          templateId: deck.templateId,
          customBackgroundUrl: deck.customBackgroundUrl,
          slideIndex: i,
          totalSlides: slides.length,
          interactive: false,
        }),
      );

      await waitTwoFrames();

      const target = host.firstElementChild as HTMLElement | null;
      if (!target) {
        throw new Error(`Slide ${i + 1} failed to mount for PDF export.`);
      }

      // Compute & cache font CSS once so Slides 2..N don't re-fetch KaTeX/Bengali fonts
      if (cachedFontEmbedCss === null) {
        try {
          cachedFontEmbedCss = await getFontEmbedCSS(target);
        } catch {
          cachedFontEmbedCss = '';
        }
      }

      const dataUrl = await toJpeg(target, {
        width: 1920,
        height: 1080,
        pixelRatio: options?.pixelRatio ?? 1.5,
        quality: options?.quality ?? 0.94,
        fontEmbedCSS: cachedFontEmbedCss || undefined,
      });

      if (i > 0) {
        pdf.addPage([1920, 1080], 'landscape');
      }
      pdf.addImage(dataUrl, 'JPEG', 0, 0, 1920, 1080, undefined, 'FAST');
    }

    const blob = pdf.output('blob');
    const safeTitle = (deck.title || 'slide-maker-deck')
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09ff]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    const filename = `${safeTitle || 'slide-maker-deck'}.pdf`;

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
