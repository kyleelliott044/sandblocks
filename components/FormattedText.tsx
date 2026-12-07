import React from 'react';
import katex from 'katex';

function normalizeToString(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map((item) => normalizeToString(item)).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `**${k}:** ${normalizeToString(v)}`)
      .join('\n');
  }
  return String(value);
}

/** Normalizes raw ASCII/Unicode math from legacy cached blocks into valid LaTeX */
function toValidLatex(expr: string): string {
  return expr
    .replace(/∑/g, '\\sum ')
    .replace(/∏/g, '\\prod ')
    .replace(/∫/g, '\\int ')
    .replace(/·/g, '\\cdot ')
    .replace(/×/g, '\\times ')
    .replace(/⊥/g, '\\perp ')
    .replace(/⇔/g, '\\iff ')
    .replace(/⇒/g, '\\implies ')
    .replace(/→/g, '\\to ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\neq ')
    .replace(/∈/g, '\\in ')
    .replace(/ℝ/g, '\\mathbb{R}')
    .replace(/α/g, '\\alpha ')
    .replace(/β/g, '\\beta ')
    .replace(/γ/g, '\\gamma ')
    .replace(/λ/g, '\\lambda ')
    .replace(/μ/g, '\\mu ')
    .replace(/θ/g, '\\theta ')
    .replace(/σ/g, '\\sigma ')
    .replace(/√\(([^()]+)\)/g, '\\sqrt{$1}')
    .replace(/\|\|([^|]+)\|\|/g, '\\|$1\\|')
    .replace(/\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}')
    .replace(/\(([^()/]+)\s*\/\s*([^()/]+)\)/g, '\\left(\\frac{$1}{$2}\\right)')
    .replace(/([a-zA-Z0-9\\|]+)\s*\/\s*\(([^()]+)\)/g, '\\frac{$1}{$2}')
    .replace(/\(([^()]+)\)\s*\/\s*([a-zA-Z0-9\\|]+)/g, '\\frac{$1}{$2}')
    .replace(/proj_\{([^}]+)\}/g, '\\operatorname{proj}_{$1}')
    .replace(/proj_([a-zA-Zα-ωΑ-Ω0-9\\]+)/g, '\\operatorname{proj}_{$1}')
    .replace(/\b(cos|sin|tan|sec|csc|cot|log|ln|exp|det|tr|dim|rank|span)\b/g, '\\$1 ')
    .replace(/<=>/g, '\\iff ')
    .replace(/->/g, '\\to ')
    .replace(/!=/g, '\\neq ')
    .replace(/<=/g, '\\le ')
    .replace(/>=/g, '\\ge ');
}

function renderKatexHtml(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(toValidLatex(latex), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return latex;
  }
}

/** Deterministic pre-pass for legacy cached text without $...$ delimiters */
function autoWrapLegacyMath(text: string): string {
  if (text.includes('$')) return text;

  // 1. If the entire line is a standalone equation (no 2+ letter English words outside math funcs)
  const strippedMathFuncs = text.replace(
    /(?:cos|sin|tan|sec|csc|cot|log|ln|exp|det|tr|dim|rank|nullity|proj|span|Nul|Col|Row|diag|max|min)(?![a-zA-Z])/gi,
    ''
  );
  const hasProseWords = /[a-zA-Z]{2,}/.test(strippedMathFuncs);
  const hasMathStructure = /[=<>⊥⇔→∑∏∫√·×]|\|\||_\{|\^\{|\)\s*\//.test(text);

  if (!hasProseWords && hasMathStructure) {
    return `$${text}$`;
  }

  // 2. Explicitly wrap known multi-token math constructs inside prose sentences first:
  //    - proj_α β or proj_{v} u
  //    - (numerator)/(denominator) e.g. (α · β)/(||α||||β||)
  //    - (numerator / denominator) e.g. (α·β / α·α)
  //    - ||v|| or ||v||^2
  //    - √(...)
  let out = text
    .replace(
      /(proj_(?:\{[^}]+\}|[a-zA-Zα-ωΑ-Ω0-9]+)(?:\s*[a-zA-Zα-ωΑ-Ω0-9_^{}|\\]+)?)/g,
      '$$$1$$'
    )
    .replace(/(\([^()]+\)\s*\/\s*\([^()]+\))/g, '$$$1$$')
    .replace(/(\([^()/]+\s+\/\s+[^()/]+\))/g, '$$$1$$')
    .replace(
      /(\|\|[^|\s]+\|\|(?:_\{[^}]+\}|_[a-zA-Z0-9]+|\^\{[^}]+\}|\^[a-zA-Z0-9+-]+)?)/g,
      '$$$1$$'
    )
    .replace(/(√\([^()]+\))/g, '$$$1$$');

  // 3. Wrap remaining compact symbolic tokens outside $...$ blocks (e.g. α·β = 0, α_i, α^T)
  const segments = out.split(/(\$[^$]+\$)/g);
  out = segments
    .map((seg) => {
      if (seg.startsWith('$') && seg.endsWith('$')) return seg;
      return seg.replace(
        /([a-zA-Zα-ωΑ-Ω0-9_^{}|\\]+(?:[_^·⊥⇔]\s*[a-zA-Zα-ωΑ-Ω0-9_^{}|\\]+)+|[∑∏∫][^,.;:!?]*)/g,
        (match) => {
          const check = match.replace(
            /(?:cos|sin|tan|sec|csc|cot|log|ln|exp|det|tr|dim|rank|proj|span)(?![a-zA-Z])/gi,
            ''
          );
          if (/[a-zA-Z]{2,}/.test(check)) return match;
          return `$${match.trim()}$`;
        }
      );
    })
    .join('');

  return out;
}

function parseInline(text: string): React.ReactNode[] {
  const safeText = autoWrapLegacyMath(normalizeToString(text));
  const parts = safeText.split(/(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$)/g);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-neutral-950">
          {parseInline(part.slice(2, -2))}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="border border-neutral-200 bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-red-700"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      const html = renderKatexHtml(part.slice(1, -1), false);
      return (
        <span
          key={idx}
          className="inline-block align-baseline text-neutral-950"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export default function FormattedText({
  content,
  inline = false,
}: {
  content: unknown;
  inline?: boolean;
}) {
  const safeContent = normalizeToString(content);
  if (!safeContent) return null;

  if (inline) {
    return <span>{parseInline(safeContent)}</span>;
  }

  const lines = safeContent.split('\n');

  return (
    <div className="space-y-3 text-sm leading-relaxed text-neutral-800">
      {lines.map((rawLine, i) => {
        const line = rawLine.trim();
        if (!line) return null;

        if (line.startsWith('$$') && line.endsWith('$$') && line.length > 4) {
          const html = renderKatexHtml(line.slice(2, -2), true);
          return (
            <div
              key={i}
              className="my-2 overflow-x-auto border-l-2 border-red-600 bg-neutral-50 px-4 py-2.5 text-neutral-950"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }

        if (line.startsWith('### ')) {
          return (
            <h4 key={i} className="pt-2 text-base font-black text-neutral-950">
              {parseInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={i} className="pt-2 text-lg font-black text-neutral-950">
              {parseInline(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-red-600" />
              <p className="flex-1">{parseInline(line.slice(2))}</p>
            </div>
          );
        }

        return <p key={i}>{parseInline(line)}</p>;
      })}
    </div>
  );
}
