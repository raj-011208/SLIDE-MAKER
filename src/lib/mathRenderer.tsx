import React from 'react';
import katex from 'katex';

interface MathSegment {
  type: 'text' | 'inline-math' | 'display-math';
  value: string;
}

/**
 * Safely splits mixed Bengali/English prose and $...$ / $$...$$ LaTeX delimiters.
 */
export function parseMixedMath(input: string): MathSegment[] {
  if (!input) return [];
  const segments: MathSegment[] = [];
  // Match $$...$$ first, then $...$ (non-escaped)
  const regex = /\$\$([\s\S]+?)\$\$|\$((?:\\\$|[^$\n])+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        value: input.slice(lastIndex, match.index),
      });
    }
    if (match[1] !== undefined) {
      segments.push({
        type: 'display-math',
        value: match[1].trim(),
      });
    } else if (match[2] !== undefined) {
      segments.push({
        type: 'inline-math',
        value: match[2].trim(),
      });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: 'text',
      value: input.slice(lastIndex),
    });
  }

  return segments;
}

export function renderKatexHtml(latex: string, displayMode: boolean): string {
  const cleaned = latex.replace(/^\$\$|\$\$$/g, '').trim();
  if (!cleaned) return '';
  try {
    return katex.renderToString(cleaned, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return cleaned;
  }
}

interface MathRichTextProps {
  content: string;
  mode?: 'mixed' | 'equation';
  className?: string;
}

export const MathRichText: React.FC<MathRichTextProps> = ({
  content,
  mode = 'mixed',
  className = '',
}) => {
  if (mode === 'equation') {
    const html = renderKatexHtml(content, true);
    return (
      <div
        className={`slide-katex w-full ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  const segments = parseMixedMath(content);
  return (
    <div className={`slide-katex whitespace-pre-wrap break-words leading-relaxed ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }
        const isDisplay = seg.type === 'display-math';
        const html = renderKatexHtml(seg.value, isDisplay);
        return isDisplay ? (
          <div
            key={idx}
            className="my-2 w-full"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <span
            key={idx}
            className="inline-block align-middle mx-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </div>
  );
};
