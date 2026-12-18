import React, { useEffect, useRef, useState } from 'react';
import { SlideSurface } from './SlideSurface';
import type { Slide, TemplateId } from '../types/slide';

interface SlideThumbnailProps {
  slide: Slide;
  templateId: TemplateId;
  customBackgroundUrl?: string;
  slideIndex: number;
  totalSlides: number;
  stageWidth?: number;
  stageHeight?: number;
  className?: string;
}

export const SlideThumbnail: React.FC<SlideThumbnailProps> = ({
  slide,
  templateId,
  customBackgroundUrl,
  slideIndex,
  totalSlides,
  stageWidth = 1920,
  stageHeight = 1080,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.16);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateScale = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setScale(w / stageWidth);
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stageWidth]);

  return (
    <div
      ref={containerRef}
      style={{ aspectRatio: `${stageWidth} / ${stageHeight}` }}
      className={`relative w-full overflow-hidden bg-slate-900 ${className}`}
    >
      <div
        style={{
          width: stageWidth,
          height: stageHeight,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
        className="pointer-events-none"
      >
        <SlideSurface
          slide={slide}
          templateId={templateId}
          customBackgroundUrl={customBackgroundUrl}
          slideIndex={slideIndex}
          totalSlides={totalSlides}
          stageWidth={stageWidth}
          stageHeight={stageHeight}
          interactive={false}
        />
      </div>
    </div>
  );
};
