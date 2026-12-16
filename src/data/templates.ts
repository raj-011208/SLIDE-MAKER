import type { Slide, SlideBlock, SlideDeck, TemplateId } from '../types/slide';

export interface SlideTemplateSpec {
  id: Exclude<TemplateId, 'custom'>;
  name: string;
  subtitle: string;
  backgroundCss: string;
  surfaceAccent: string;
  defaultTextColor: string;
  defaultHeadingColor: string;
  defaultMutedColor: string;
  isDark: boolean;
}

export const BUILTIN_TEMPLATES: SlideTemplateSpec[] = [
  {
    id: 'dark-board',
    name: 'Dark Board Mode',
    subtitle: 'Deep slate surface engineered for anti-glare 4K smart boards',
    backgroundCss: 'linear-gradient(135deg, #0b1120 0%, #111b33 55%, #0f172a 100%)',
    surfaceAccent: '#38bdf8',
    defaultTextColor: '#f8fafc',
    defaultHeadingColor: '#7dd3fc',
    defaultMutedColor: '#94a3b8',
    isDark: true,
  },
  {
    id: 'classic-chalkboard',
    name: 'Classic White Chalkboard',
    subtitle: 'Crisp high-contrast paper canvas for bright classrooms',
    backgroundCss: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
    surfaceAccent: '#1e3a8a',
    defaultTextColor: '#0f172a',
    defaultHeadingColor: '#1e40af',
    defaultMutedColor: '#475569',
    isDark: false,
  },
  {
    id: 'modern-academic',
    name: 'Modern Academic',
    subtitle: 'Structured indigo header bar with clean studio framing',
    backgroundCss: 'linear-gradient(160deg, #f8fafc 0%, #eef2ff 100%)',
    surfaceAccent: '#3730a3',
    defaultTextColor: '#0f172a',
    defaultHeadingColor: '#312e81',
    defaultMutedColor: '#475569',
    isDark: false,
  },
];

export function getTemplateSpec(templateId: TemplateId): SlideTemplateSpec {
  return BUILTIN_TEMPLATES.find((t) => t.id === templateId) ?? BUILTIN_TEMPLATES[0];
}

export function buildDefaultBlocksForProblem(
  _problemNumber: string,
  _subjectTag: string,
  _title: string,
  content: string,
  templateId: TemplateId,
  equations: string[] = [],
): SlideBlock[] {
  const spec = getTemplateSpec(templateId);
  const isCustom = templateId === 'custom';
  const idBase = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const bodyY = isCustom ? 185 : 110;
  const bodyHeight = isCustom
    ? equations.length > 0 && !content.includes('$$')
      ? 450
      : 740
    : equations.length > 0 && !content.includes('$$')
      ? 530
      : 820;

  const blocks: SlideBlock[] = [
    {
      id: `blk_${idBase}_body`,
      kind: 'mixed',
      content: content || 'Click to edit problem text and LaTeX equations...',
      x: 110,
      y: bodyY,
      width: 1700,
      height: bodyHeight,
      fontSize: 42,
      color: spec.defaultTextColor,
      align: 'left',
      bold: false,
      italic: false,
    },
  ];

  // If standalone equations were returned and aren't already in display $$...$$ inside content,
  // add a dedicated large equation block below the problem prose.
  const unusedEquations = equations.filter((eq) => !content.includes(eq.trim()));
  if (unusedEquations.length > 0) {
    blocks.push({
      id: `blk_${idBase}_eq`,
      kind: 'equation',
      content: unusedEquations.join(' \\\\[0.5em] '),
      x: 140,
      y: isCustom ? 660 : 670,
      width: 1640,
      height: 270,
      fontSize: 48,
      color: spec.defaultTextColor,
      align: 'center',
      bold: false,
      italic: false,
    });
  }

  return blocks;
}

export function createBlankSlide(index: number, templateId: TemplateId): Slide {
  const spec = getTemplateSpec(templateId);
  const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `slide_${stamp}`,
    title: `Slide ${index + 1}`,
    problemNumber: `Problem ${String(index + 1).padStart(2, '0')}`,
    subjectTag: 'Mathematics',
    blocks: [
      {
        id: `blk_${stamp}_1`,
        kind: 'heading',
        content: `Problem ${String(index + 1).padStart(2, '0')}  ·  Mathematics`,
        x: 110,
        y: 78,
        width: 1700,
        height: 86,
        fontSize: 34,
        color: spec.defaultHeadingColor,
        align: 'left',
        bold: true,
        italic: false,
      },
      {
        id: `blk_${stamp}_2`,
        kind: 'mixed',
        content:
          'Double-click to type Bengali or English text. Wrap formulas in $...$ for inline math or use the Math Symbol Palette above.',
        x: 110,
        y: 205,
        width: 1700,
        height: 360,
        fontSize: 40,
        color: spec.defaultTextColor,
        align: 'left',
        bold: false,
        italic: false,
      },
      {
        id: `blk_${stamp}_3`,
        kind: 'equation',
        content: '\\int_{0}^{\\pi/2} \\sin^2(x)\\,dx = \\frac{\\pi}{4}',
        x: 140,
        y: 610,
        width: 1640,
        height: 280,
        fontSize: 50,
        color: spec.defaultTextColor,
        align: 'center',
        bold: false,
        italic: false,
      },
    ],
  };
}

export function createSampleDemoDeck(ownerId = 'local-demo'): SlideDeck {
  const nowIso = new Date().toISOString();
  return {
    id: 'demo_hsc_higher_math',
    ownerId,
    title: 'HSC Higher Math — Calculus & Matrices (Sample)',
    subject: 'HSC Higher Math 2nd Paper',
    templateId: 'dark-board',
    slideCount: 3,
    isDemo: true,
    createdAt: nowIso,
    updatedAt: nowIso,
    slides: [
      {
        id: 'demo_slide_1',
        title: 'Definite Integral Property',
        problemNumber: 'প্রশ্ন ০১',
        subjectTag: 'যোগজীকরণ (Calculus)',
        blocks: [
          {
            id: 'demo_b1_hdr',
            kind: 'heading',
            content: 'প্রশ্ন ০১  ·  যোগজীকরণ (Definite Integration)',
            x: 110,
            y: 76,
            width: 1700,
            height: 84,
            fontSize: 34,
            color: '#7dd3fc',
            align: 'left',
            bold: true,
            italic: false,
          },
          {
            id: 'demo_b1_body',
            kind: 'mixed',
            content:
              'প্রমাণ কর যে, নির্দিষ্ট যোগজের ধর্ম ব্যবহার করে:\n\n(ক) $f(x) = \\sin x + \\cos x$ হলে মান নির্ণয় কর:\n(খ) দেখাও যে নিচের নির্দিষ্ট যোগজটির মান $\\frac{\\pi}{4}$:',
            x: 110,
            y: 196,
            width: 1700,
            height: 360,
            fontSize: 40,
            color: '#f8fafc',
            align: 'left',
            bold: false,
            italic: false,
          },
          {
            id: 'demo_b1_eq',
            kind: 'equation',
            content: 'I = \\int_{0}^{\\pi/2} \\frac{\\sqrt{\\sin x}}{\\sqrt{\\sin x} + \\sqrt{\\cos x}} \\, dx = \\frac{\\pi}{4}',
            x: 120,
            y: 600,
            width: 1680,
            height: 310,
            fontSize: 52,
            color: '#f8fafc',
            align: 'center',
            bold: false,
            italic: false,
          },
        ],
      },
      {
        id: 'demo_slide_2',
        title: 'Matrix Inverse & Determinant',
        problemNumber: 'Problem 02',
        subjectTag: 'Matrices & Determinants',
        blocks: [
          {
            id: 'demo_b2_hdr',
            kind: 'heading',
            content: 'Problem 02  ·  Matrices & Linear Algebra',
            x: 110,
            y: 76,
            width: 1700,
            height: 84,
            fontSize: 34,
            color: '#7dd3fc',
            align: 'left',
            bold: true,
            italic: false,
          },
          {
            id: 'demo_b2_body',
            kind: 'mixed',
            content:
              'Given the matrix $A$ below, find $\\det(A)$ and compute $A^{-1}$ if $A$ is non-singular. Also verify that $A \\cdot A^{-1} = I_3$.',
            x: 110,
            y: 196,
            width: 1700,
            height: 260,
            fontSize: 40,
            color: '#f8fafc',
            align: 'left',
            bold: false,
            italic: false,
          },
          {
            id: 'demo_b2_eq',
            kind: 'equation',
            content:
              'A = \\begin{pmatrix} 1 & 2 & -1 \\\\ 2 & 1 & 3 \\\\ 1 & -1 & 2 \\end{pmatrix}, \\qquad \\lim_{x \\to 0} \\frac{\\sin(kx)}{x} = k',
            x: 120,
            y: 520,
            width: 1680,
            height: 390,
            fontSize: 48,
            color: '#f8fafc',
            align: 'center',
            bold: false,
            italic: false,
          },
        ],
      },
      {
        id: 'demo_slide_3',
        title: 'Trigonometry & Complex Roots',
        problemNumber: 'প্রশ্ন ০৩',
        subjectTag: 'ত্রিকোণমিতি ও জটিল সংখ্যা',
        blocks: [
          {
            id: 'demo_b3_hdr',
            kind: 'heading',
            content: 'প্রশ্ন ০৩  ·  বিপরীত ত্রিকোণমিতিক ফাংশন',
            x: 110,
            y: 76,
            width: 1700,
            height: 84,
            fontSize: 34,
            color: '#7dd3fc',
            align: 'left',
            bold: true,
            italic: false,
          },
          {
            id: 'demo_b3_body',
            kind: 'mixed',
            content:
              'সমাধান কর এবং প্রমাণ দেখাও যে:\nযদি $\\tan^{-1} x + \\tan^{-1} y + \\tan^{-1} z = \\pi$ হয়, তবে প্রমাণ কর যে $x + y + z = xyz$।\nযেখানে $x, y, z \\in \\mathbb{R}^+$ এবং $\\forall \\theta \\in (0, \\frac{\\pi}{2})$:',
            x: 110,
            y: 196,
            width: 1700,
            height: 390,
            fontSize: 38,
            color: '#f8fafc',
            align: 'left',
            bold: false,
            italic: false,
          },
          {
            id: 'demo_b3_eq',
            kind: 'equation',
            content: '\\frac{d}{dx}\\left(\\tan^{-1} x\\right) = \\frac{1}{1 + x^2}, \\qquad \\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}',
            x: 120,
            y: 620,
            width: 1680,
            height: 290,
            fontSize: 46,
            color: '#f8fafc',
            align: 'center',
            bold: false,
            italic: false,
          },
        ],
      },
    ],
  };
}
