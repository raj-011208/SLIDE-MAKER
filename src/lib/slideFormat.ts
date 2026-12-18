export type SlideSizePresetId = '16:9' | '1280x720' | '101x56' | '4:3' | 'a4-landscape' | 'custom';
export type SlideResolutionScale = 1 | 1.5 | 2 | 3;
export type SlideExportFormat = 'png' | 'jpeg';
export type CustomSizeUnit = 'cm' | 'px' | 'pt';

export interface SlideFormatSettings {
  sizePreset: SlideSizePresetId;
  customWidth: number;
  customHeight: number;
  customUnit: CustomSizeUnit;
  resolutionScale: SlideResolutionScale;
  exportFormat: SlideExportFormat;
  jpegQuality: number;
}

export interface SlideSizePreset {
  id: SlideSizePresetId;
  label: string;
  shortLabel: string;
  detail: string;
  stageWidth: number;
  stageHeight: number;
  pdfUnit: 'px' | 'cm' | 'pt';
  pdfWidth: number;
  pdfHeight: number;
}

export interface SlideResolutionOption {
  scale: SlideResolutionScale;
  label: string;
  shortLabel: string;
  badgeText: string;
  detail: string;
}

export interface ResolvedSlideDimensions {
  sizePreset: SlideSizePresetId;
  stageWidth: number;
  stageHeight: number;
  pdfUnit: 'px' | 'cm' | 'pt';
  pdfWidth: number;
  pdfHeight: number;
  aspectRatio: number;
  outputPixelWidth: number;
  outputPixelHeight: number;
  sizeLabel: string;
  resolutionLabel: string;
}

export const SLIDE_SIZE_PRESETS: SlideSizePreset[] = [
  {
    id: '16:9',
    label: '16:9 Widescreen Smart Board',
    shortLabel: '16:9 HD/4K',
    detail: '1920 × 1080 px',
    stageWidth: 1920,
    stageHeight: 1080,
    pdfUnit: 'px',
    pdfWidth: 1920,
    pdfHeight: 1080,
  },
  {
    id: '1280x720',
    label: '1280 × 720 pt Lecture PDF (16:9)',
    shortLabel: '1280 × 720 pt',
    detail: '45.16 × 25.4 cm · 1920×1080',
    stageWidth: 1920,
    stageHeight: 1080,
    pdfUnit: 'pt',
    pdfWidth: 1280,
    pdfHeight: 720,
  },
  {
    id: '101x56',
    label: '101 × 56 Wide Smart Board',
    shortLabel: '101 × 56',
    detail: '101 × 56 cm (101:56)',
    stageWidth: 1920,
    stageHeight: Math.round((1920 * 56) / 101), // 1065 px virtual height
    pdfUnit: 'cm',
    pdfWidth: 101,
    pdfHeight: 56,
  },
  {
    id: '4:3',
    label: '4:3 Classic Classroom',
    shortLabel: '4:3 Classic',
    detail: '1920 × 1440 px',
    stageWidth: 1920,
    stageHeight: 1440,
    pdfUnit: 'px',
    pdfWidth: 1920,
    pdfHeight: 1440,
  },
  {
    id: 'a4-landscape',
    label: 'A4 Print Landscape',
    shortLabel: 'A4 Landscape',
    detail: '29.7 × 21 cm',
    stageWidth: 1920,
    stageHeight: Math.round((1920 * 21) / 29.7), // 1358 px
    pdfUnit: 'cm',
    pdfWidth: 29.7,
    pdfHeight: 21,
  },
  {
    id: 'custom',
    label: 'Custom Size (W × H)',
    shortLabel: 'Custom',
    detail: 'Any Width × Height',
    stageWidth: 1920,
    stageHeight: 1080,
    pdfUnit: 'cm',
    pdfWidth: 101,
    pdfHeight: 56,
  },
];

export const SLIDE_RESOLUTION_OPTIONS: SlideResolutionOption[] = [
  {
    scale: 1,
    label: 'Full HD 1080p (1×)',
    shortLabel: '1× 1080p',
    badgeText: '1920×1080',
    detail: 'Standard lecture PDF resolution',
  },
  {
    scale: 1.5,
    label: 'Crisp QHD (1.5×)',
    shortLabel: '1.5× QHD',
    badgeText: '2880w',
    detail: 'Balanced size & clarity',
  },
  {
    scale: 2,
    label: 'Ultra 4K UHD (2×)',
    shortLabel: '2× 4K UHD',
    badgeText: '3840w',
    detail: 'Sharp default · Zero blur',
  },
  {
    scale: 3,
    label: 'Studio Max 6K (3×)',
    shortLabel: '3× 6K Max',
    badgeText: '5760w',
    detail: 'Maximum print & smart-board crispness',
  },
];

export const DEFAULT_SLIDE_FORMAT_SETTINGS: SlideFormatSettings = {
  sizePreset: '16:9',
  customWidth: 101,
  customHeight: 56,
  customUnit: 'cm',
  resolutionScale: 2,
  exportFormat: 'png',
  jpegQuality: 0.96,
};

const GLOBAL_SETTINGS_KEY = 'slide_maker_slide_settings_v1';
const DECK_SETTINGS_KEY = 'slide_maker_deck_settings_v1';

function sanitizeScale(val: unknown): SlideResolutionScale {
  if (val === 1 || val === 1.5 || val === 2 || val === 3) return val;
  return 2;
}

function sanitizePreset(val: unknown): SlideSizePresetId {
  if (
    val === '16:9' ||
    val === '1280x720' ||
    val === '101x56' ||
    val === '4:3' ||
    val === 'a4-landscape' ||
    val === 'custom'
  ) {
    return val;
  }
  return '16:9';
}

export function sanitizeSlideFormatSettings(
  raw?: Partial<SlideFormatSettings> | null,
): SlideFormatSettings {
  const customWidth = Number(raw?.customWidth);
  const customHeight = Number(raw?.customHeight);
  const jpegQuality = Number(raw?.jpegQuality);

  return {
    sizePreset: sanitizePreset(raw?.sizePreset),
    customWidth:
      Number.isFinite(customWidth) && customWidth >= 10 && customWidth <= 10000
        ? customWidth
        : DEFAULT_SLIDE_FORMAT_SETTINGS.customWidth,
    customHeight:
      Number.isFinite(customHeight) && customHeight >= 10 && customHeight <= 10000
        ? customHeight
        : DEFAULT_SLIDE_FORMAT_SETTINGS.customHeight,
    customUnit: raw?.customUnit === 'px' ? 'px' : raw?.customUnit === 'pt' ? 'pt' : 'cm',
    resolutionScale: sanitizeScale(raw?.resolutionScale),
    exportFormat: raw?.exportFormat === 'jpeg' ? 'jpeg' : 'png',
    jpegQuality:
      Number.isFinite(jpegQuality) && jpegQuality >= 0.7 && jpegQuality <= 1
        ? jpegQuality
        : DEFAULT_SLIDE_FORMAT_SETTINGS.jpegQuality,
  };
}

export function resolveSlideDimensions(
  input?: Partial<SlideFormatSettings> | null,
): ResolvedSlideDimensions {
  const settings = sanitizeSlideFormatSettings(input);
  const stageWidth = 1920;

  if (settings.sizePreset === 'custom') {
    const w = Math.max(10, settings.customWidth);
    const h = Math.max(10, settings.customHeight);
    const rawStageHeight = Math.round((stageWidth * h) / w);
    const stageHeight = Math.max(640, Math.min(2600, rawStageHeight));
    const outputPixelWidth = Math.round(stageWidth * settings.resolutionScale);
    const outputPixelHeight = Math.round(stageHeight * settings.resolutionScale);

    return {
      sizePreset: 'custom',
      stageWidth,
      stageHeight,
      pdfUnit: settings.customUnit,
      pdfWidth: w,
      pdfHeight: h,
      aspectRatio: stageWidth / stageHeight,
      outputPixelWidth,
      outputPixelHeight,
      sizeLabel: `${w} × ${h} ${settings.customUnit}`,
      resolutionLabel: `${outputPixelWidth} × ${outputPixelHeight} px (${settings.resolutionScale}×)`,
    };
  }

  const preset =
    SLIDE_SIZE_PRESETS.find((p) => p.id === settings.sizePreset) || SLIDE_SIZE_PRESETS[0];
  const outputPixelWidth = Math.round(preset.stageWidth * settings.resolutionScale);
  const outputPixelHeight = Math.round(preset.stageHeight * settings.resolutionScale);

  return {
    sizePreset: preset.id,
    stageWidth: preset.stageWidth,
    stageHeight: preset.stageHeight,
    pdfUnit: preset.pdfUnit,
    pdfWidth: preset.pdfWidth,
    pdfHeight: preset.pdfHeight,
    aspectRatio: preset.stageWidth / preset.stageHeight,
    outputPixelWidth,
    outputPixelHeight,
    sizeLabel:
      preset.id === '101x56'
        ? '101 × 56 cm'
        : preset.id === '1280x720'
          ? '1280 × 720 pt'
          : preset.detail,
    resolutionLabel: `${outputPixelWidth} × ${outputPixelHeight} px (${settings.resolutionScale}×)`,
  };
}

export function loadGlobalSlideFormatSettings(): SlideFormatSettings {
  try {
    const raw = localStorage.getItem(GLOBAL_SETTINGS_KEY);
    if (raw) {
      return sanitizeSlideFormatSettings(JSON.parse(raw) as Partial<SlideFormatSettings>);
    }
  } catch {
    // Ignore storage read errors
  }
  return { ...DEFAULT_SLIDE_FORMAT_SETTINGS };
}

export function saveGlobalSlideFormatSettings(settings: SlideFormatSettings): void {
  try {
    localStorage.setItem(GLOBAL_SETTINGS_KEY, JSON.stringify(sanitizeSlideFormatSettings(settings)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadDeckSlideFormatSettings(deckId?: string | null): SlideFormatSettings {
  const globalSettings = loadGlobalSlideFormatSettings();
  if (!deckId) return globalSettings;
  try {
    const raw = localStorage.getItem(DECK_SETTINGS_KEY);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, Partial<SlideFormatSettings>>;
      if (map && map[deckId]) {
        return sanitizeSlideFormatSettings({ ...globalSettings, ...map[deckId] });
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return globalSettings;
}

export function saveDeckSlideFormatSettings(
  deckId: string,
  settings: SlideFormatSettings,
): void {
  const clean = sanitizeSlideFormatSettings(settings);
  saveGlobalSlideFormatSettings(clean);
  if (!deckId) return;
  try {
    const raw = localStorage.getItem(DECK_SETTINGS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, SlideFormatSettings>) : {};
    const entries = Object.entries({ ...map, [deckId]: clean }).slice(-40);
    localStorage.setItem(DECK_SETTINGS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}
