import React, { useEffect, useRef, useState } from 'react';
import { SlideSurface } from './SlideSurface';
import type { Slide, TemplateId } from '../types/slide';

interface SlideThumbnailProps {
  slide: Slide;
  templateId: TemplateId;
  customBackgroundUrl?: string;
  slideIndex: number;
  totalSlides: number;
  className?: string;
}

export const SlideThumbnail: React.FC<SlideThumbnailProps> = ({
  slide,
  templateId,
  customBackgroundUrl,
  slideIndex,
  totalSlides,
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
        setScale(w / 1920);
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full aspect-video overflow-hidden bg-slate-900 ${className}`}
    >
      <div
        style={{
          width: 1920,
          height: 1080,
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
          interactive={false}
        />
      </div>
    </div>
  );
};
