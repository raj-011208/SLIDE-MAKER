import React from 'react';
import { getTemplateSpec } from '../data/templates';
import { MathRichText } from '../lib/mathRenderer';
import type { Slide, SlideBlock, TemplateId } from '../types/slide';

interface SlideSurfaceProps {
  slide: Slide;
  templateId: TemplateId;
  customBackgroundUrl?: string;
  slideIndex: number;
  totalSlides: number;
  stageWidth?: number;
  stageHeight?: number;
  interactive?: boolean;
  selectedBlockId?: string | null;
  editingBlockId?: string | null;
  onSelectBlock?: (blockId: string) => void;
  onDoubleClickBlock?: (blockId: string) => void;
  onPointerDownBlock?: (e: React.PointerEvent, block: SlideBlock) => void;
  onPointerDownResize?: (e: React.PointerEvent, block: SlideBlock, handle: 'se' | 'e' | 's') => void;
}

/**
 * Virtual slide stage used identically for Editor, Thumbnails, Dashboard previews, PNG & PDF export.
 */
export const SlideSurface: React.FC<SlideSurfaceProps> = ({
  slide,
  templateId,
  customBackgroundUrl,
  slideIndex,
  totalSlides,
  stageWidth = 1920,
  stageHeight = 1080,
  interactive = false,
  selectedBlockId = null,
  editingBlockId = null,
  onSelectBlock,
  onDoubleClickBlock,
  onPointerDownBlock,
  onPointerDownResize,
}) => {
  const spec = getTemplateSpec(templateId);
  const useCustomBg = templateId === 'custom' && Boolean(customBackgroundUrl);
  const isRemoteUrl = Boolean(customBackgroundUrl && /^https?:/i.test(customBackgroundUrl));

  return (
    <div
      className="relative overflow-hidden select-none"
      style={{
        width: `${stageWidth}px`,
        height: `${stageHeight}px`,
        background: useCustomBg ? '#0f172a' : spec.backgroundCss,
        fontFamily: '"DM Sans", "Hind Siliguri", system-ui, sans-serif',
      }}
    >
      {/* Custom Background Image */}
      {useCustomBg && customBackgroundUrl && (
        <img
          src={customBackgroundUrl}
          alt="Custom slide background"
          crossOrigin={isRemoteUrl ? 'anonymous' : undefined}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />
      )}

      {/* Template Architectural Framing (Vector Crisp at Any Zoom) */}
      {!useCustomBg && templateId === 'dark-board' && (
        <div className="absolute inset-0 pointer-events-none">
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
              backgroundSize: '64px 64px',
            }}
          />
          <div className="absolute top-0 left-0 right-0 h-2 bg-sky-400/80" />
          <div className="absolute inset-x-16 top-[168px] h-px bg-slate-700/70" />
        </div>
      )}

      {!useCustomBg && templateId === 'classic-chalkboard' && (
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute inset-10 border-2 border-slate-200 rounded-2xl" />
          <div className="absolute inset-x-20 top-[168px] h-[2px] bg-blue-900/15" />
        </div>
      )}

      {!useCustomBg && templateId === 'modern-academic' && (
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-0 left-0 right-0 h-[168px] bg-indigo-950/[0.06] border-b border-indigo-200/80" />
          <div className="absolute top-0 left-0 bottom-0 w-4 bg-indigo-700" />
          <div className="absolute bottom-0 right-0 w-[420px] h-[420px] rounded-full bg-indigo-500/[0.04] translate-x-1/3 translate-y-1/3" />
        </div>
      )}

      {/* Slide Blocks */}
      {slide.blocks.map((block) => {
        const isSelected = interactive && selectedBlockId === block.id;
        const isEditing = interactive && editingBlockId === block.id;

        return (
          <div
            key={block.id}
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectBlock?.(block.id);
            }}
            onDoubleClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onDoubleClickBlock?.(block.id);
            }}
            onPointerDown={(e) => {
              if (!interactive || isEditing) return;
              onPointerDownBlock?.(e, block);
            }}
            style={{
              position: 'absolute',
              left: `${block.x}px`,
              top: `${block.y}px`,
              width: `${block.width}px`,
              minHeight: `${block.height}px`,
              fontSize: `${block.fontSize}px`,
              color: block.color,
              textAlign: block.align,
              fontWeight: block.bold ? 700 : 400,
              fontStyle: block.italic ? 'italic' : 'normal',
            }}
            className={`px-6 py-4 rounded-xl transition-shadow ${
              interactive ? 'cursor-move' : ''
            } ${
              isSelected
                ? 'ring-4 ring-indigo-500 bg-indigo-500/[0.06] shadow-lg'
                : interactive
                  ? 'hover:ring-2 hover:ring-indigo-400/50'
                  : ''
            }`}
          >
            <MathRichText
              content={block.content}
              mode={block.kind === 'equation' ? 'equation' : 'mixed'}
            />

            {/* Resize Handles */}
            {isSelected && !isEditing && (
              <>
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onPointerDownResize?.(e, block, 'e');
                  }}
                  title="Resize width"
                  className="absolute top-1/2 -right-3 -translate-y-1/2 w-5 h-12 rounded-full bg-white border-2 border-indigo-600 shadow cursor-ew-resize"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onPointerDownResize?.(e, block, 's');
                  }}
                  title="Resize height"
                  className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-12 h-5 rounded-full bg-white border-2 border-indigo-600 shadow cursor-ns-resize"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onPointerDownResize?.(e, block, 'se');
                  }}
                  title="Resize box"
                  className="absolute -bottom-3 -right-3 w-6 h-6 rounded-full bg-indigo-600 border-2 border-white shadow cursor-nwse-resize"
                />
              </>
            )}
          </div>
        );
      })}

      {/* Slide Footer (hidden on custom institution backgrounds to avoid overlapping custom footers) */}
      {!useCustomBg && (
        <div
          className="absolute bottom-7 left-20 right-20 flex items-center justify-between text-[22px] font-medium pointer-events-none"
          style={{ color: spec.defaultMutedColor }}
        >
          <span className="tracking-tight opacity-80">{slide.subjectTag || 'Mathematics'}</span>
          <span className="tabular-nums opacity-80">
            {slideIndex + 1} / {totalSlides}
          </span>
        </div>
      )}
    </div>
  );
};
