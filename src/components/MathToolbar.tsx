import React, { useMemo, useState } from 'react';
import katex from 'katex';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Keyboard,
  Plus,
  Sigma,
  Trash2,
  Type,
} from 'lucide-react';
import type { BlockKind, CustomSymbolPreset, SlideBlock, TextAlign } from '../types/slide';

interface SymbolKey {
  label: string;
  previewLatex: string;
  insertLatex: string;
  title: string;
}

interface SymbolCategory {
  id: string;
  label: string;
  symbols: SymbolKey[];
}

const MATH_CATEGORIES: SymbolCategory[] = [
  {
    id: 'calculus',
    label: 'Calculus',
    symbols: [
      {
        label: 'Indefinite Integral',
        previewLatex: '\\int f(x)',
        insertLatex: '\\int f(x)\\,dx',
        title: 'Indefinite Integral',
      },
      {
        label: 'Definite Integral',
        previewLatex: '\\int_{a}^{b}',
        insertLatex: '\\int_{a}^{b} f(x)\\,dx',
        title: 'Definite Integral',
      },
      {
        label: 'Double Integral',
        previewLatex: '\\iint',
        insertLatex: '\\iint_{D} f(x,y)\\,dA',
        title: 'Double Integral',
      },
      {
        label: 'Triple Integral',
        previewLatex: '\\iiint',
        insertLatex: '\\iiint_{V} f(x,y,z)\\,dV',
        title: 'Triple Integral',
      },
      {
        label: 'Contour Integral',
        previewLatex: '\\oint',
        insertLatex: '\\oint_{C} \\vec{F}\\cdot d\\vec{r}',
        title: 'Closed Loop Integral',
      },
      {
        label: 'Evaluation Bar',
        previewLatex: '\\Big|_{a}^{b}',
        insertLatex: '\\Big|_{a}^{b}',
        title: 'Definite Integral Evaluation Limits',
      },
      {
        label: 'Derivative',
        previewLatex: '\\frac{d}{dx}',
        insertLatex: '\\frac{d}{dx}\\left( \\right)',
        title: 'First Derivative d/dx',
      },
      {
        label: '2nd Derivative',
        previewLatex: '\\frac{d^2y}{dx^2}',
        insertLatex: '\\frac{d^2y}{dx^2}',
        title: 'Second Derivative',
      },
      {
        label: 'Partial',
        previewLatex: '\\frac{\\partial}{\\partial x}',
        insertLatex: '\\frac{\\partial f}{\\partial x}',
        title: 'Partial Derivative',
      },
      {
        label: 'Limit x->0',
        previewLatex: '\\lim_{x \\to 0}',
        insertLatex: '\\lim_{x \\to 0} ',
        title: 'Limit as x approaches 0',
      },
      {
        label: 'Limit x->a',
        previewLatex: '\\lim_{x \\to a}',
        insertLatex: '\\lim_{x \\to a} ',
        title: 'Limit as x approaches a',
      },
      {
        label: 'Limit n->inf',
        previewLatex: '\\lim_{n \\to \\infty}',
        insertLatex: '\\lim_{n \\to \\infty} ',
        title: 'Limit as n approaches infinity',
      },
      {
        label: 'Sum',
        previewLatex: '\\sum_{i=1}^{n}',
        insertLatex: '\\sum_{i=1}^{n} ',
        title: 'Summation',
      },
      {
        label: 'Product',
        previewLatex: '\\prod_{i=1}^{n}',
        insertLatex: '\\prod_{i=1}^{n} ',
        title: 'Product Notation',
      },
    ],
  },
  {
    id: 'algebra',
    label: 'Algebra & Matrices',
    symbols: [
      { label: 'Fraction', previewLatex: '\\frac{a}{b}', insertLatex: '\\frac{a}{b}', title: 'Fraction' },
      { label: 'Square Root', previewLatex: '\\sqrt{x}', insertLatex: '\\sqrt{x}', title: 'Square Root' },
      { label: 'nth Root', previewLatex: '\\sqrt[n]{x}', insertLatex: '\\sqrt[n]{x}', title: 'nth Root' },
      { label: 'Exponent', previewLatex: 'x^{n}', insertLatex: 'x^{n}', title: 'Superscript / Power' },
      { label: 'Subscript', previewLatex: 'x_{n}', insertLatex: 'x_{n}', title: 'Subscript' },
      { label: 'e^x', previewLatex: 'e^{x}', insertLatex: 'e^{x}', title: 'Exponential' },
      { label: 'ln x', previewLatex: '\\ln(x)', insertLatex: '\\ln(x)', title: 'Natural Log' },
      { label: 'log_a', previewLatex: '\\log_{a} x', insertLatex: '\\log_{a} x', title: 'Logarithm Base a' },
      { label: 'Abs', previewLatex: '|x|', insertLatex: '|x|', title: 'Absolute Value' },
      { label: 'nCr', previewLatex: '\\binom{n}{r}', insertLatex: '\\binom{n}{r}', title: 'Combination nCr' },
      { label: 'nPr', previewLatex: '{}^{n}P_{r}', insertLatex: '{}^{n}P_{r}', title: 'Permutation nPr' },
      {
        label: '2x2 Matrix',
        previewLatex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
        insertLatex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
        title: '2×2 Parenthesis Matrix',
      },
      {
        label: '2x2 Bracket',
        previewLatex: '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}',
        insertLatex: '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}',
        title: '2×2 Bracket Matrix',
      },
      {
        label: '3x3 Matrix',
        previewLatex: '\\begin{bmatrix} \\cdot & \\cdot \\\\ \\cdot & \\cdot \\end{bmatrix}_{3\\times 3}',
        insertLatex:
          '\\begin{pmatrix} a_{11} & a_{12} & a_{13} \\\\ a_{21} & a_{22} & a_{23} \\\\ a_{31} & a_{32} & a_{33} \\end{pmatrix}',
        title: '3×3 Matrix',
      },
      {
        label: '2x2 Det',
        previewLatex: '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}',
        insertLatex: '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}',
        title: '2×2 Determinant',
      },
      {
        label: '3x3 Det',
        previewLatex: '\\begin{vmatrix} \\cdot & \\cdot \\\\ \\cdot & \\cdot \\end{vmatrix}_{3\\times 3}',
        insertLatex:
          '\\begin{vmatrix} a_{1} & b_{1} & c_{1} \\\\ a_{2} & b_{2} & c_{2} \\\\ a_{3} & b_{3} & c_{3} \\end{vmatrix}',
        title: '3×3 Determinant',
      },
      { label: 'Inverse', previewLatex: 'A^{-1}', insertLatex: 'A^{-1}', title: 'Matrix Inverse' },
      { label: 'Transpose', previewLatex: 'A^{T}', insertLatex: 'A^{T}', title: 'Matrix Transpose' },
      { label: 'Plus-Minus', previewLatex: '\\pm', insertLatex: '\\pm ', title: 'Plus or Minus' },
      { label: 'Not Equal', previewLatex: '\\neq', insertLatex: '\\neq ', title: 'Not Equal' },
      { label: 'Approx', previewLatex: '\\approx', insertLatex: '\\approx ', title: 'Approximately Equal' },
      { label: 'Identical', previewLatex: '\\equiv', insertLatex: '\\equiv ', title: 'Identical / Congruent' },
      { label: 'Less/Eq', previewLatex: '\\leq', insertLatex: '\\leq ', title: 'Less than or equal' },
      { label: 'Greater/Eq', previewLatex: '\\geq', insertLatex: '\\geq ', title: 'Greater than or equal' },
    ],
  },
  {
    id: 'trig',
    label: 'Trig, Vectors & Complex',
    symbols: [
      { label: 'sin', previewLatex: '\\sin\\theta', insertLatex: '\\sin\\theta', title: 'Sine' },
      { label: 'cos', previewLatex: '\\cos\\theta', insertLatex: '\\cos\\theta', title: 'Cosine' },
      { label: 'tan', previewLatex: '\\tan\\theta', insertLatex: '\\tan\\theta', title: 'Tangent' },
      { label: 'cot', previewLatex: '\\cot\\theta', insertLatex: '\\cot\\theta', title: 'Cotangent' },
      { label: 'sec', previewLatex: '\\sec\\theta', insertLatex: '\\sec\\theta', title: 'Secant' },
      { label: 'csc', previewLatex: '\\csc\\theta', insertLatex: '\\csc\\theta', title: 'Cosecant' },
      { label: 'arcsin', previewLatex: '\\sin^{-1}x', insertLatex: '\\sin^{-1} x', title: 'Inverse Sine' },
      { label: 'arccos', previewLatex: '\\cos^{-1}x', insertLatex: '\\cos^{-1} x', title: 'Inverse Cosine' },
      { label: 'arctan', previewLatex: '\\tan^{-1}x', insertLatex: '\\tan^{-1} x', title: 'Inverse Tangent' },
      { label: 'Vector a', previewLatex: '\\vec{a}', insertLatex: '\\vec{a}', title: 'Vector' },
      { label: 'Unit i', previewLatex: '\\hat{i}', insertLatex: '\\hat{i}', title: 'Unit Vector i' },
      { label: 'Unit j', previewLatex: '\\hat{j}', insertLatex: '\\hat{j}', title: 'Unit Vector j' },
      { label: 'Unit k', previewLatex: '\\hat{k}', insertLatex: '\\hat{k}', title: 'Unit Vector k' },
      { label: 'Dot Product', previewLatex: '\\vec{a}\\cdot\\vec{b}', insertLatex: '\\vec{a}\\cdot\\vec{b}', title: 'Dot Product' },
      { label: 'Cross Product', previewLatex: '\\vec{a}\\times\\vec{b}', insertLatex: '\\vec{a}\\times\\vec{b}', title: 'Cross Product' },
      { label: 'Magnitude', previewLatex: '|\\vec{a}|', insertLatex: '|\\vec{a}|', title: 'Vector Magnitude' },
      { label: 'Conjugate', previewLatex: '\\bar{z}', insertLatex: '\\bar{z}', title: 'Complex Conjugate' },
      { label: 'omega', previewLatex: '\\omega', insertLatex: '\\omega', title: 'Cube Root of Unity / Omega' },
    ],
  },
  {
    id: 'greek',
    label: 'Greek & Geometry',
    symbols: [
      { label: 'theta', previewLatex: '\\theta', insertLatex: '\\theta', title: 'Theta' },
      { label: 'alpha', previewLatex: '\\alpha', insertLatex: '\\alpha', title: 'Alpha' },
      { label: 'beta', previewLatex: '\\beta', insertLatex: '\\beta', title: 'Beta' },
      { label: 'gamma', previewLatex: '\\gamma', insertLatex: '\\gamma', title: 'Gamma' },
      { label: 'delta', previewLatex: '\\delta', insertLatex: '\\delta', title: 'Delta (lowercase)' },
      { label: 'Delta', previewLatex: '\\Delta', insertLatex: '\\Delta', title: 'Delta (uppercase)' },
      { label: 'pi', previewLatex: '\\pi', insertLatex: '\\pi', title: 'Pi' },
      { label: 'infinity', previewLatex: '\\infty', insertLatex: '\\infty', title: 'Infinity' },
      { label: 'lambda', previewLatex: '\\lambda', insertLatex: '\\lambda', title: 'Lambda' },
      { label: 'mu', previewLatex: '\\mu', insertLatex: '\\mu', title: 'Mu' },
      { label: 'phi', previewLatex: '\\phi', insertLatex: '\\phi', title: 'Phi' },
      { label: 'sigma', previewLatex: '\\sigma', insertLatex: '\\sigma', title: 'Sigma' },
      { label: 'Degree', previewLatex: '90^{\\circ}', insertLatex: '^{\\circ}', title: 'Degree Symbol' },
      { label: 'Angle', previewLatex: '\\angle ABC', insertLatex: '\\angle ', title: 'Angle' },
      { label: 'Triangle', previewLatex: '\\triangle ABC', insertLatex: '\\triangle ', title: 'Triangle' },
      { label: 'Perp', previewLatex: '\\perp', insertLatex: '\\perp ', title: 'Perpendicular' },
      { label: 'Parallel', previewLatex: '\\parallel', insertLatex: '\\parallel ', title: 'Parallel' },
      { label: 'Congruent', previewLatex: '\\cong', insertLatex: '\\cong ', title: 'Congruent' },
    ],
  },
  {
    id: 'sets',
    label: 'Sets & Logic',
    symbols: [
      { label: 'in', previewLatex: '\\in', insertLatex: '\\in ', title: 'Element of' },
      { label: 'notin', previewLatex: '\\notin', insertLatex: '\\notin ', title: 'Not element of' },
      { label: 'subset', previewLatex: '\\subset', insertLatex: '\\subset ', title: 'Proper Subset' },
      { label: 'subseteq', previewLatex: '\\subseteq', insertLatex: '\\subseteq ', title: 'Subset or Equal' },
      { label: 'cup', previewLatex: '\\cup', insertLatex: '\\cup ', title: 'Union' },
      { label: 'cap', previewLatex: '\\cap', insertLatex: '\\cap ', title: 'Intersection' },
      { label: 'Set Diff', previewLatex: 'A\\setminus B', insertLatex: '\\setminus ', title: 'Set Difference' },
      { label: 'emptyset', previewLatex: '\\emptyset', insertLatex: '\\emptyset', title: 'Empty Set' },
      { label: 'forall', previewLatex: '\\forall', insertLatex: '\\forall ', title: 'For All' },
      { label: 'exists', previewLatex: '\\exists', insertLatex: '\\exists ', title: 'There Exists' },
      { label: 'implies', previewLatex: '\\implies', insertLatex: '\\implies ', title: 'Implies' },
      { label: 'iff', previewLatex: '\\iff', insertLatex: '\\iff ', title: 'If and Only If' },
      { label: 'Therefore', previewLatex: '\\therefore', insertLatex: '\\therefore ', title: 'Therefore' },
      { label: 'Because', previewLatex: '\\because', insertLatex: '\\because ', title: 'Because' },
      { label: 'Real', previewLatex: '\\mathbb{R}', insertLatex: '\\mathbb{R}', title: 'Real Numbers' },
      { label: 'Natural', previewLatex: '\\mathbb{N}', insertLatex: '\\mathbb{N}', title: 'Natural Numbers' },
      { label: 'Integer', previewLatex: '\\mathbb{Z}', insertLatex: '\\mathbb{Z}', title: 'Integers' },
      { label: 'Complex', previewLatex: '\\mathbb{C}', insertLatex: '\\mathbb{C}', title: 'Complex Numbers' },
    ],
  },
];

const COLOR_SWATCHES = [
  { label: 'Chalk White', value: '#f8fafc' },
  { label: 'Sky Accent', value: '#7dd3fc' },
  { label: 'Warm Amber', value: '#fde047' },
  { label: 'Slate Ink', value: '#0f172a' },
  { label: 'Indigo Ink', value: '#1e3a8a' },
  { label: 'Emerald Ink', value: '#047857' },
];

interface MathToolbarProps {
  selectedBlock: SlideBlock | null;
  paletteOpen: boolean;
  examReferences?: string[];
  customSymbols?: CustomSymbolPreset[];
  onTogglePalette: () => void;
  onUpdateBlock: (patch: Partial<SlideBlock>) => void;
  onInsertLatex: (latex: string) => void;
  onInsertText?: (plainText: string) => void;
  onAddBlock: (kind: BlockKind) => void;
  onDeleteBlock: () => void;
}

export const MathToolbar: React.FC<MathToolbarProps> = ({
  selectedBlock,
  paletteOpen,
  examReferences = [],
  customSymbols = [],
  onTogglePalette,
  onUpdateBlock,
  onInsertLatex,
  onInsertText,
  onAddBlock,
  onDeleteBlock,
}) => {
  const [activeCategory, setActiveCategory] = useState<string>('calculus');

  const renderedCategories = useMemo(() => {
    const map: Record<string, Array<SymbolKey & { html: string }>> = {};
    for (const cat of MATH_CATEGORIES) {
      map[cat.id] = cat.symbols.map((sym) => ({
        ...sym,
        html: katex.renderToString(sym.previewLatex, {
          displayMode: false,
          throwOnError: false,
          strict: false,
        }),
      }));
    }
    return map;
  }, []);

  const renderedCustomSymbols = useMemo(
    () =>
      customSymbols.map((sym) => ({
        ...sym,
        html: katex.renderToString(sym.previewLatex, {
          displayMode: false,
          throwOnError: false,
          strict: false,
        }),
      })),
    [customSymbols],
  );

  const currentSymbols = renderedCategories[activeCategory] || [];

  return (
    <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 select-none">
      {/* Primary Formatting Strip */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Insert New Blocks */}
          <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onAddBlock('mixed')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              title="Add text & inline math block"
            >
              <Type className="w-3.5 h-3.5" />
              <span>+ Text Box</span>
            </button>
            <button
              type="button"
              onClick={() => onAddBlock('equation')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              title="Add display LaTeX equation block"
            >
              <Sigma className="w-3.5 h-3.5" />
              <span>+ Equation</span>
            </button>
          </div>

          {/* Formatting for Selected Block */}
          {selectedBlock ? (
            <>
              {/* Font Size (Classroom Smart-Board Range) */}
              <div className="flex items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-800">
                <label
                  htmlFor="block-font-size"
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
                >
                  Size
                </label>
                <select
                  id="block-font-size"
                  value={selectedBlock.fontSize}
                  onChange={(e) => onUpdateBlock({ fontSize: Number(e.target.value) })}
                  className="px-2 py-1 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {[24, 28, 32, 36, 40, 44, 48, 54, 60, 68, 76].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
              </div>

              {/* Bold / Italic */}
              <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onUpdateBlock({ bold: !selectedBlock.bold })}
                  title="Bold"
                  aria-pressed={selectedBlock.bold}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    selectedBlock.bold
                      ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateBlock({ italic: !selectedBlock.italic })}
                  title="Italic"
                  aria-pressed={selectedBlock.italic}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    selectedBlock.italic
                      ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Italic className="w-4 h-4" />
                </button>
              </div>

              {/* Alignment */}
              <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-800">
                {(
                  [
                    { val: 'left', icon: AlignLeft, label: 'Align left' },
                    { val: 'center', icon: AlignCenter, label: 'Align center' },
                    { val: 'right', icon: AlignRight, label: 'Align right' },
                  ] as const
                ).map(({ val, icon: Icon, label }) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onUpdateBlock({ align: val as TextAlign })}
                    title={label}
                    aria-pressed={selectedBlock.align === val}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      selectedBlock.align === val
                        ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                ))}
              </div>

              {/* Color Swatches + Picker */}
              <div className="flex items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-800">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    onClick={() => onUpdateBlock({ color: swatch.value })}
                    title={swatch.label}
                    aria-label={`Color ${swatch.label}`}
                    className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                      selectedBlock.color.toLowerCase() === swatch.value.toLowerCase()
                        ? 'border-indigo-500 ring-2 ring-indigo-300 dark:ring-indigo-500/50 scale-110'
                        : 'border-slate-300 dark:border-slate-600 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.value }}
                  />
                ))}
                <input
                  type="color"
                  value={selectedBlock.color}
                  onChange={(e) => onUpdateBlock({ color: e.target.value })}
                  title="Custom text color"
                  aria-label="Custom text color"
                  className="w-6 h-6 p-0 border border-slate-200 dark:border-slate-700 rounded cursor-pointer bg-transparent"
                />
              </div>

              {/* Block Kind Switch */}
              <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-800">
                <select
                  aria-label="Block Mode"
                  value={selectedBlock.kind}
                  onChange={(e) => onUpdateBlock({ kind: e.target.value as BlockKind })}
                  className="px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="heading">Heading</option>
                  <option value="mixed">Text + Inline Math ($...$)</option>
                  <option value="equation">Display Equation (LaTeX)</option>
                </select>
              </div>

              {/* Delete Block */}
              <button
                type="button"
                onClick={onDeleteBlock}
                title="Delete selected box"
                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400 px-1">
              Click any text or equation box on the slide to format, drag, or resize
            </span>
          )}
        </div>

        {/* Interactive Math Keyboard Toggle */}
        <button
          type="button"
          onClick={onTogglePalette}
          aria-expanded={paletteOpen}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            paletteOpen
              ? 'bg-indigo-700 dark:bg-indigo-600 text-white border-indigo-700 dark:border-indigo-600'
              : 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/70'
          }`}
        >
          <Keyboard className="w-4 h-4" />
          <span>Math Symbol Keyboard</span>
        </button>
      </div>

      {/* Collapsible Interactive Math Keyboard */}
      {paletteOpen && (
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              {MATH_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeCategory === cat.id
                      ? 'bg-indigo-700 dark:bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
              {(customSymbols.length > 0 || examReferences.length > 0) && (
                <button
                  type="button"
                  onClick={() => setActiveCategory('presets')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeCategory === 'presets'
                      ? 'bg-indigo-700 dark:bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Exam Refs &amp; Presets
                </button>
              )}
            </div>

            <span className="text-xs text-slate-500 dark:text-slate-400">
              {activeCategory === 'presets'
                ? 'Admin-curated formulas & university/board reference tags'
                : 'Click any symbol to insert its LaTeX directly into the active math block'}
            </span>
          </div>

          {activeCategory === 'presets' ? (
            <div className="space-y-2.5">
              {renderedCustomSymbols.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {renderedCustomSymbols.map((sym) => (
                    <button
                      key={sym.id}
                      type="button"
                      onClick={() => onInsertLatex(sym.insertLatex)}
                      title={`${sym.title}: ${sym.insertLatex}`}
                      className="min-h-[42px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/60 rounded-xl text-slate-900 dark:text-slate-100 flex items-center gap-2 transition-colors cursor-pointer shadow-2xs"
                    >
                      <span
                        className="text-sm leading-none"
                        dangerouslySetInnerHTML={{ __html: sym.html }}
                      />
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {sym.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {examReferences.length > 0 && onInsertText && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1">
                    Board / Uni Tags:
                  </span>
                  {examReferences.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onInsertText(` ${tag}`)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {currentSymbols.map((sym) => (
                <button
                  key={sym.label + sym.insertLatex}
                  type="button"
                  onClick={() => onInsertLatex(sym.insertLatex)}
                  title={`${sym.title}: ${sym.insertLatex}`}
                  className="min-h-[42px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/60 rounded-xl text-slate-900 dark:text-slate-100 flex items-center gap-2 transition-colors cursor-pointer shadow-2xs"
                >
                  <span
                    className="text-sm leading-none"
                    dangerouslySetInnerHTML={{ __html: sym.html }}
                  />
                  <Plus className="w-3 h-3 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
