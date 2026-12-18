import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileImage,
  Loader2,
  Maximize2,
  Palette,
  Plus,
  Save,
  Trash2,
  GripVertical,
  Eye,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { BUILTIN_TEMPLATES, createBlankSlide, getTemplateSpec } from '../data/templates';
import { MathRichText } from '../lib/mathRenderer';
import {
  SLIDE_RESOLUTION_OPTIONS,
  SLIDE_SIZE_PRESETS,
  resolveSlideDimensions,
  type CustomSizeUnit,
  type SlideFormatSettings,
  type SlideSizePresetId,
} from '../lib/slideFormat';
import { MathToolbar } from './MathToolbar';
import { SlideSurface } from './SlideSurface';
import { SlideThumbnail } from './SlideThumbnail';
import type {
  BlockKind,
  PlatformPublicConfig,
  Slide,
  SlideBlock,
  SlideDeck,
  TemplateId,
} from '../types/slide';

interface SlideEditorProps {
  deck: SlideDeck;
  user: User | null;
  saving: boolean;
  exporting: boolean;
  exportingPng?: boolean;
  exportProgress: { current: number; total: number; percent?: number } | null;
  saveStatusMessage: string | null;
  platformConfig?: PlatformPublicConfig | null;
  formatSettings: SlideFormatSettings;
  onChangeFormatSettings: (next: SlideFormatSettings) => void;
  onBack: () => void;
  onChangeDeck: (updated: SlideDeck) => void;
  onSaveDeck: (deck: SlideDeck) => Promise<void>;
  onDownloadPdf: (deck: SlideDeck) => Promise<void>;
  onDownloadSlidePng?: (deck: SlideDeck, slideIndex: number) => Promise<void>;
  onCancelExport?: () => void;
  externalSlideIndex?: number;
  onActiveSlideIndexChange?: (index: number) => void;
}

type DragState =
  | {
      type: 'move';
      blockId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      type: 'resize';
      blockId: string;
      handle: 'se' | 'e' | 's';
      startClientX: number;
      startClientY: number;
      origW: number;
      origH: number;
    }
  | null;

export const SlideEditor: React.FC<SlideEditorProps> = ({
  deck,
  user,
  saving,
  exporting,
  exportingPng = false,
  exportProgress,
  saveStatusMessage,
  platformConfig,
  formatSettings,
  onChangeFormatSettings,
  onBack,
  onChangeDeck,
  onSaveDeck,
  onDownloadPdf,
  onDownloadSlidePng,
  onCancelExport,
  externalSlideIndex,
  onActiveSlideIndexChange,
}) => {
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [draggedSlideIdx, setDraggedSlideIdx] = useState<number | null>(null);

  const stageContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [stageScale, setStageScale] = useState(0.5);
  const [dragState, setDragState] = useState<DragState>(null);

  const dims = resolveSlideDimensions(formatSettings);
  const exportPercent = exportProgress
    ? Math.min(
        100,
        Math.max(
          0,
          exportProgress.percent ??
            Math.round((exportProgress.current / Math.max(1, exportProgress.total)) * 100),
        ),
      )
    : 0;
  const safeSlideIndex = Math.min(activeSlideIndex, Math.max(0, deck.slides.length - 1));

  useEffect(() => {
    if (typeof externalSlideIndex === 'number' && externalSlideIndex >= 0) {
      setActiveSlideIndex(Math.min(externalSlideIndex, Math.max(0, deck.slides.length - 1)));
    }
  }, [externalSlideIndex, deck.slides.length]);

  useEffect(() => {
    onActiveSlideIndexChange?.(safeSlideIndex);
  }, [safeSlideIndex, onActiveSlideIndexChange]);

  const activeSlide = deck.slides[safeSlideIndex];
  const selectedBlock = activeSlide?.blocks.find((b) => b.id === selectedBlockId) || null;
  const editingBlock = activeSlide?.blocks.find((b) => b.id === editingBlockId) || null;

  // Responsive Dynamic Stage Scaling (101x56, 16:9, 4:3, A4, Custom)
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;

    const updateScale = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        const scaleW = w / dims.stageWidth;
        const scaleH = h / dims.stageHeight;
        setStageScale(Math.min(scaleW, scaleH));
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, [paletteOpen, editingBlockId, dims.stageWidth, dims.stageHeight]);

  // Global Pointer Move / Up for smooth Drag & Resize in stage coordinates
  useEffect(() => {
    if (!dragState || !activeSlide) return;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = (e.clientX - dragState.startClientX) / stageScale;
      const dy = (e.clientY - dragState.startClientY) / stageScale;

      const updatedSlides = deck.slides.map((s, idx) => {
        if (idx !== safeSlideIndex) return s;
        return {
          ...s,
          blocks: s.blocks.map((b) => {
            if (b.id !== dragState.blockId) return b;
            if (dragState.type === 'move') {
              return {
                ...b,
                x: Math.max(
                  20,
                  Math.min(dims.stageWidth - b.width - 20, Math.round(dragState.origX + dx)),
                ),
                y: Math.max(20, Math.min(dims.stageHeight - 80, Math.round(dragState.origY + dy))),
              };
            } else {
              const nextW =
                dragState.handle === 's'
                  ? b.width
                  : Math.max(
                      240,
                      Math.min(dims.stageWidth - 40 - b.x, Math.round(dragState.origW + dx)),
                    );
              const nextH =
                dragState.handle === 'e'
                  ? b.height
                  : Math.max(
                      70,
                      Math.min(dims.stageHeight - 40 - b.y, Math.round(dragState.origH + dy)),
                    );
              return { ...b, width: nextW, height: nextH };
            }
          }),
        };
      });

      onChangeDeck({ ...deck, slides: updatedSlides, slideCount: updatedSlides.length });
    };

    const handlePointerUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [
    dragState,
    stageScale,
    deck,
    safeSlideIndex,
    activeSlide,
    onChangeDeck,
    dims.stageWidth,
    dims.stageHeight,
  ]);

  const updateActiveSlide = (updater: (slide: Slide) => Slide) => {
    const updatedSlides = deck.slides.map((s, idx) =>
      idx === safeSlideIndex ? updater(s) : s,
    );
    onChangeDeck({
      ...deck,
      slides: updatedSlides,
      slideCount: updatedSlides.length,
    });
  };

  const handleUpdateBlock = (patch: Partial<SlideBlock>) => {
    const targetId = editingBlockId || selectedBlockId;
    if (!targetId) return;
    updateActiveSlide((s) => ({
      ...s,
      blocks: s.blocks.map((b) => (b.id === targetId ? { ...b, ...patch } : b)),
    }));
  };

  const handleAddBlock = (kind: BlockKind) => {
    const spec = getTemplateSpec(deck.templateId);
    const id = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const newBlock: SlideBlock = {
      id,
      kind,
      content:
        kind === 'equation'
          ? '\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}'
          : 'New problem text or inline equation $f(x) = x^2 + 1$',
      x: 140,
      y: kind === 'equation' ? 580 : 320,
      width: 1640,
      height: kind === 'equation' ? 240 : 220,
      fontSize: kind === 'equation' ? 48 : 40,
      color: spec.defaultTextColor,
      align: kind === 'equation' ? 'center' : 'left',
      bold: false,
      italic: false,
    };

    updateActiveSlide((s) => ({ ...s, blocks: [...s.blocks, newBlock] }));
    setSelectedBlockId(id);
    setEditingBlockId(id);
  };

  const handleDeleteBlock = () => {
    const targetId = editingBlockId || selectedBlockId;
    if (!targetId) return;
    updateActiveSlide((s) => ({
      ...s,
      blocks: s.blocks.filter((b) => b.id !== targetId),
    }));
    setSelectedBlockId(null);
    setEditingBlockId(null);
  };

  const handleInsertLatex = (latex: string) => {
    // Ensure a block is selected/editing
    let target = editingBlock || selectedBlock || activeSlide?.blocks[activeSlide.blocks.length - 1];
    if (!target) {
      handleAddBlock('equation');
      return;
    }

    if (editingBlockId !== target.id) {
      setSelectedBlockId(target.id);
      setEditingBlockId(target.id);
    }

    const isPureEquation = target.kind === 'equation';
    const textarea = textareaRef.current;

    if (textarea && editingBlockId === target.id) {
      const start = textarea.selectionStart ?? target.content.length;
      const end = textarea.selectionEnd ?? target.content.length;
      const before = target.content.slice(0, start);
      const after = target.content.slice(end);

      // In mixed text mode, wrap in $...$ if not already inside an open $ delimiter
      let snippet = latex;
      if (!isPureEquation) {
        const dollarCountBefore = (before.match(/(?<!\\)\$/g) || []).length;
        const insideDollar = dollarCountBefore % 2 === 1;
        snippet = insideDollar ? latex : `$${latex}$`;
      }

      const nextContent = `${before}${snippet}${after}`;
      updateActiveSlide((s) => ({
        ...s,
        blocks: s.blocks.map((b) => (b.id === target!.id ? { ...b, content: nextContent } : b)),
      }));

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const cursor = start + snippet.length;
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(cursor, cursor);
        }
      });
    } else {
      const snippet = isPureEquation ? ` ${latex}` : ` $${latex}$`;
      updateActiveSlide((s) => ({
        ...s,
        blocks: s.blocks.map((b) =>
          b.id === target!.id ? { ...b, content: `${b.content}${snippet}` } : b,
        ),
      }));
    }
  };

  const handleInsertPlainText = (plainText: string) => {
    const target = editingBlock || selectedBlock || activeSlide?.blocks[activeSlide.blocks.length - 1];
    if (!target) {
      handleAddBlock('mixed');
      return;
    }
    if (editingBlockId !== target.id) {
      setSelectedBlockId(target.id);
      setEditingBlockId(target.id);
    }
    const textarea = textareaRef.current;
    if (textarea && editingBlockId === target.id) {
      const start = textarea.selectionStart ?? target.content.length;
      const end = textarea.selectionEnd ?? target.content.length;
      const nextContent = `${target.content.slice(0, start)}${plainText}${target.content.slice(end)}`;
      updateActiveSlide((s) => ({
        ...s,
        blocks: s.blocks.map((b) => (b.id === target.id ? { ...b, content: nextContent } : b)),
      }));
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const cursor = start + plainText.length;
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(cursor, cursor);
        }
      });
    } else {
      updateActiveSlide((s) => ({
        ...s,
        blocks: s.blocks.map((b) =>
          b.id === target.id ? { ...b, content: `${b.content}${plainText}` } : b,
        ),
      }));
    }
  };

  const handleAddSlide = () => {
    if (deck.slides.length >= 50) return;
    const blank = createBlankSlide(deck.slides.length, deck.templateId);
    const updatedSlides = [...deck.slides, blank];
    onChangeDeck({ ...deck, slides: updatedSlides, slideCount: updatedSlides.length });
    setActiveSlideIndex(updatedSlides.length - 1);
    setSelectedBlockId(null);
    setEditingBlockId(null);
  };

  const handleDuplicateSlide = (idx: number) => {
    if (deck.slides.length >= 50) return;
    const source = deck.slides[idx];
    const stamp = Date.now().toString(36);
    const cloned: Slide = {
      ...source,
      id: `slide_${stamp}_${Math.random().toString(36).slice(2, 5)}`,
      title: `${source.title} (Copy)`,
      blocks: source.blocks.map((b, bIdx) => ({
        ...b,
        id: `blk_${stamp}_${bIdx}_${Math.random().toString(36).slice(2, 5)}`,
      })),
    };
    const updatedSlides = [...deck.slides];
    updatedSlides.splice(idx + 1, 0, cloned);
    onChangeDeck({ ...deck, slides: updatedSlides, slideCount: updatedSlides.length });
    setActiveSlideIndex(idx + 1);
  };

  const handleDeleteSlide = (idx: number) => {
    if (deck.slides.length <= 1) return;
    const updatedSlides = deck.slides.filter((_, i) => i !== idx);
    onChangeDeck({ ...deck, slides: updatedSlides, slideCount: updatedSlides.length });
    setActiveSlideIndex(Math.max(0, Math.min(idx, updatedSlides.length - 1)));
    setSelectedBlockId(null);
    setEditingBlockId(null);
  };

  const handleReorderSlide = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= deck.slides.length) return;
    const updatedSlides = [...deck.slides];
    const [moved] = updatedSlides.splice(fromIdx, 1);
    updatedSlides.splice(toIdx, 0, moved);
    onChangeDeck({ ...deck, slides: updatedSlides, slideCount: updatedSlides.length });
    setActiveSlideIndex(toIdx);
  };

  const handleSwitchTemplate = (newTpl: TemplateId) => {
    const prevSpec = getTemplateSpec(deck.templateId);
    const nextSpec = getTemplateSpec(newTpl);

    // Automatically adjust default dark/light text colors so contrast stays razor-sharp
    const updatedSlides = deck.slides.map((slide) => ({
      ...slide,
      blocks: slide.blocks.map((b) => {
        if (b.kind === 'heading' && b.color.toLowerCase() === prevSpec.defaultHeadingColor.toLowerCase()) {
          return { ...b, color: nextSpec.defaultHeadingColor };
        }
        if (b.color.toLowerCase() === prevSpec.defaultTextColor.toLowerCase()) {
          return { ...b, color: nextSpec.defaultTextColor };
        }
        return b;
      }),
    }));

    onChangeDeck({
      ...deck,
      templateId: newTpl,
      slides: updatedSlides,
      slideCount: updatedSlides.length,
    });
    setTemplateMenuOpen(false);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-100 dark:bg-slate-950 overflow-hidden transition-colors">
      {/* Editor Action Bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>My Slides</span>
          </button>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-800" />

          <input
            type="text"
            value={deck.title}
            onChange={(e) => onChangeDeck({ ...deck, title: e.target.value })}
            aria-label="Presentation Title"
            maxLength={140}
            className="text-sm font-bold text-slate-900 dark:text-slate-100 font-display bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-indigo-600 dark:focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950 rounded-lg px-2.5 py-1 w-56 sm:w-72 truncate focus:outline-none"
          />

          {/* Template Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setFormatMenuOpen(false);
                setTemplateMenuOpen((o) => !o);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              <span>Theme</span>
            </button>

            {templateMenuOpen && (
              <div className="absolute left-0 mt-2 w-60 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-2 z-40">
                {BUILTIN_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSwitchTemplate(tpl.id)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <span>{tpl.name}</span>
                    {deck.templateId === tpl.id && (
                      <Check className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                    )}
                  </button>
                ))}
                {deck.customBackgroundUrl && (
                  <button
                    type="button"
                    onClick={() => handleSwitchTemplate('custom')}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <span>Custom Background</span>
                    {deck.templateId === 'custom' && (
                      <Check className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Web Slide Size & Resolution Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setTemplateMenuOpen(false);
                setFormatMenuOpen((o) => !o);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
              title="Set web slide size (including 101×56) and export resolution"
            >
              <Maximize2 className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              <span>
                {formatSettings.sizePreset === '101x56'
                  ? '101×56'
                  : formatSettings.sizePreset === '1280x720'
                    ? '1280×720 pt'
                    : formatSettings.sizePreset === 'custom'
                      ? `${formatSettings.customWidth}×${formatSettings.customHeight}`
                      : formatSettings.sizePreset.toUpperCase()}
                {' · '}
                {formatSettings.resolutionScale}× {formatSettings.exportFormat.toUpperCase()}
              </span>
            </button>

            {formatMenuOpen && (
              <div className="absolute left-0 mt-2 w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl p-4 z-50 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Web Slide Size &amp; Resolution
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {dims.sizeLabel} · {dims.outputPixelWidth}×{dims.outputPixelHeight} px
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormatMenuOpen(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                    aria-label="Close slide settings"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Slide Size Presets */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Slide Size &amp; Ratio
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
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
                          className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-indigo-700 dark:border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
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
                    <div className="pt-2 grid grid-cols-3 gap-2">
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
                          className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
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
                          className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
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
                          className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="cm">cm</option>
                          <option value="px">px</option>
                          <option value="pt">pt</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* Export Resolution Scale */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Resolution Sharpness
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SLIDE_RESOLUTION_OPTIONS.map((opt) => {
                      const active = formatSettings.resolutionScale === opt.scale;
                      return (
                        <button
                          key={opt.scale}
                          type="button"
                          onClick={() =>
                            onChangeFormatSettings({
                              ...formatSettings,
                              resolutionScale: opt.scale,
                            })
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-indigo-700 dark:border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <span>{opt.shortLabel}</span>
                            <span className="text-[10px] opacity-75 tabular-nums">
                              {opt.badgeText}
                            </span>
                          </div>
                          <div className="text-[10px] opacity-75 truncate">{opt.detail}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Lossless PNG vs JPEG Format */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Image Compression Inside PDF
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeFormatSettings({ ...formatSettings, exportFormat: 'png' })
                      }
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        formatSettings.exportFormat === 'png'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Lossless PNG (Crisp)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeFormatSettings({ ...formatSettings, exportFormat: 'jpeg' })
                      }
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        formatSettings.exportFormat === 'jpeg'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Compact JPEG
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {saveStatusMessage && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hidden xl:inline">
              {saveStatusMessage}
            </span>
          )}

          <button
            type="button"
            onClick={() => void onSaveDeck(deck)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-700 dark:text-indigo-400" />
            ) : (
              <Save className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
            )}
            <span>{saving ? 'Saving...' : user ? 'Save to Account' : 'Save (Sign In)'}</span>
          </button>

          {onDownloadSlidePng && (
            <button
              type="button"
              onClick={() => void onDownloadSlidePng(deck, safeSlideIndex)}
              disabled={exportingPng || exporting}
              title={`Download Slide ${safeSlideIndex + 1} as crisp ${dims.outputPixelWidth}×${dims.outputPixelHeight} PNG`}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 tabular-nums"
            >
              {exportingPng ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-700 dark:text-indigo-400" />
              ) : (
                <FileImage className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              )}
              <span>{exportingPng ? `PNG ${exportPercent}%` : 'Slide PNG'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void onDownloadPdf(deck)}
            disabled={exporting || exportingPng}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 tabular-nums"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>
              {exporting && exportProgress
                ? `Exporting ${exportPercent}% (${exportProgress.current}/${exportProgress.total})`
                : 'Download High-Res PDF'}
            </span>
          </button>

          {(exporting || exportingPng) && onCancelExport && (
            <button
              type="button"
              onClick={onCancelExport}
              className="inline-flex items-center gap-1 px-3 py-2 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/60 text-red-700 dark:text-red-400 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

      {(exporting || exportingPng) && (
        <div
          role="progressbar"
          aria-valuenow={exportPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Slide export progress"
          className="w-full h-1 bg-slate-200 dark:bg-slate-800 shrink-0"
        >
          <div
            className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-200 ease-out"
            style={{ width: `${exportPercent}%` }}
          />
        </div>
      )}

      {/* Formatting & Math Symbol Toolbar */}
      <MathToolbar
        selectedBlock={selectedBlock}
        paletteOpen={paletteOpen}
        examReferences={platformConfig?.examReferences}
        customSymbols={platformConfig?.customSymbols}
        onTogglePalette={() => setPaletteOpen((p) => !p)}
        onUpdateBlock={handleUpdateBlock}
        onInsertLatex={handleInsertLatex}
        onInsertText={handleInsertPlainText}
        onAddBlock={handleAddBlock}
        onDeleteBlock={handleDeleteBlock}
      />

      {/* Main Workspace: Left Slide Strip + Center 16:9 Canvas + Bottom Block Editor */}
      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar: Vertical Slide Thumbnails */}
        <aside className="w-56 sm:w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0">
          <div className="px-3.5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
              Slides ({deck.slides.length})
            </span>
            <button
              type="button"
              onClick={handleAddSlide}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Blank Slide</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-3">
            {deck.slides.map((slide, idx) => {
              const isActive = idx === safeSlideIndex;
              return (
                <div
                  key={slide.id}
                  draggable
                  onDragStart={() => setDraggedSlideIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedSlideIdx !== null) {
                      handleReorderSlide(draggedSlideIdx, idx);
                      setDraggedSlideIdx(null);
                    }
                  }}
                  onClick={() => {
                    setActiveSlideIndex(idx);
                    setSelectedBlockId(null);
                    setEditingBlockId(null);
                  }}
                  className={`group rounded-xl border p-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-indigo-700 dark:border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30 ring-1 ring-indigo-700 dark:ring-indigo-500'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5 px-0.5">
                    <div className="flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 cursor-grab" />
                      <span>{idx + 1}</span>
                    </div>

                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateSlide(idx);
                        }}
                        title="Duplicate slide"
                        className="p-1 text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-400 rounded cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      {deck.slides.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSlide(idx);
                          }}
                          title="Delete slide"
                          className="p-1 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg overflow-hidden border border-slate-200/80 dark:border-slate-800">
                    <SlideThumbnail
                      slide={slide}
                      templateId={deck.templateId}
                      customBackgroundUrl={deck.customBackgroundUrl}
                      slideIndex={idx}
                      totalSlides={deck.slides.length}
                      stageWidth={dims.stageWidth}
                      stageHeight={dims.stageHeight}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center Stage + Inline LaTeX & Text Editor Drawer */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Dynamic Web Slide Stage Area */}
          <div
            ref={stageContainerRef}
            onClick={() => {
              setSelectedBlockId(null);
              setEditingBlockId(null);
              setFormatMenuOpen(false);
              setTemplateMenuOpen(false);
            }}
            className="flex-1 p-5 sm:p-8 flex items-center justify-center overflow-hidden min-h-0"
          >
            {activeSlide && (
              <div
                style={{
                  width: Math.round(dims.stageWidth * stageScale),
                  height: Math.round(dims.stageHeight * stageScale),
                }}
                className="relative rounded-xl shadow-xl border border-slate-300/70 dark:border-slate-700/80 overflow-hidden bg-slate-900 shrink-0"
              >
                <div
                  style={{
                    width: dims.stageWidth,
                    height: dims.stageHeight,
                    transform: `scale(${stageScale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <SlideSurface
                    slide={activeSlide}
                    templateId={deck.templateId}
                    customBackgroundUrl={deck.customBackgroundUrl}
                    slideIndex={safeSlideIndex}
                    totalSlides={deck.slides.length}
                    stageWidth={dims.stageWidth}
                    stageHeight={dims.stageHeight}
                    interactive
                    selectedBlockId={selectedBlockId}
                    editingBlockId={editingBlockId}
                    onSelectBlock={(id) => {
                      setSelectedBlockId(id);
                      if (editingBlockId && editingBlockId !== id) {
                        setEditingBlockId(null);
                      }
                    }}
                    onDoubleClickBlock={(id) => {
                      setSelectedBlockId(id);
                      setEditingBlockId(id);
                    }}
                    onPointerDownBlock={(e, block) => {
                      setSelectedBlockId(block.id);
                      setDragState({
                        type: 'move',
                        blockId: block.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: block.x,
                        origY: block.y,
                      });
                    }}
                    onPointerDownResize={(e, block, handle) => {
                      setDragState({
                        type: 'resize',
                        blockId: block.id,
                        handle,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origW: block.width,
                        origH: block.height,
                      });
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Live Text & LaTeX Block Editor Dock (opens when double-clicking or clicking Edit Content) */}
          {selectedBlock && (
            <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 shrink-0">
              <div className="max-w-6xl mx-auto">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {editingBlock ? 'Editing Block Content & LaTeX' : 'Selected Block'}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedBlock.kind === 'equation'
                        ? 'Pure LaTeX Display Equation Mode'
                        : 'Use $...$ for inline math or $$...$$ for display equations'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {!editingBlock ? (
                      <button
                        type="button"
                        onClick={() => setEditingBlockId(selectedBlock.id)}
                        className="px-3 py-1 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        Edit Text / LaTeX
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingBlockId(null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Done</span>
                      </button>
                    )}
                  </div>
                </div>

                {editingBlock && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <textarea
                      ref={textareaRef}
                      rows={3}
                      value={editingBlock.content}
                      onChange={(e) => handleUpdateBlock({ content: e.target.value })}
                      placeholder={
                        editingBlock.kind === 'equation'
                          ? 'Enter LaTeX e.g. \\int_{0}^{\\pi/2} \\sin x \\, dx'
                          : 'Type Bengali or English text with $...$ LaTeX equations'
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500 resize-y"
                    />

                    <div className="px-4 py-2.5 bg-slate-900 dark:bg-slate-950 border border-slate-800 text-slate-50 rounded-xl overflow-y-auto max-h-32">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
                        <Eye className="w-3 h-3" />
                        <span>Live KaTeX Preview</span>
                      </div>
                      <div className="text-base">
                        <MathRichText
                          content={editingBlock.content}
                          mode={editingBlock.kind === 'equation' ? 'equation' : 'mixed'}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
