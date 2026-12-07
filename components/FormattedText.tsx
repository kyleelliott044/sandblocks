import React from 'react';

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

/** Converts common LaTeX macros into clean Unicode symbols before rendering sub/superscripts */
function cleanLatexCommands(expr: string): string {
  return expr
    .replace(/\\sum/g, '∑')
    .replace(/\\prod/g, '∏')
    .replace(/\\int/g, '∫')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1) / ($2)')
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\perp/g, '⊥')
    .replace(/\\iff/g, '⇔')
    .replace(/\\implies/g, '⇒')
    .replace(/\\to|\\rightarrow/g, '→')
    .replace(/\\le|\\leq/g, '≤')
    .replace(/\\ge|\\geq/g, '≥')
    .replace(/\\neq|\\ne/g, '≠')
    .replace(/\\in/g, '∈')
    .replace(/\\mathbb\{R\}/g, 'ℝ')
    .replace(/\\mathbb\{C\}/g, 'ℂ')
    .replace(/\\mathbb\{N\}/g, 'ℕ')
    .replace(/\\mathbb\{Z\}/g, 'ℤ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\theta/g, 'θ')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\Sigma/g, '∑')
    .replace(/\\operatorname\{([^}]+)\}/g, '$1')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\\left\|/g, '‖')
    .replace(/\\right\|/g, '‖')
    .replace(/\|\|/g, '‖')
    .replace(/<=>/g, '⇔')
    .replace(/->/g, '→')
    .replace(/!=/g, '≠')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥');
}

/** Renders subscripts (_{...} or _x) and superscripts (^{...} or ^x) cleanly */
function renderMathTokens(raw: string, keyPrefix: string): React.ReactNode[] {
  const cleaned = cleanLatexCommands(raw);

  // Match _{...}, _singleChar, ^{...}, or ^singleChar
  const tokenRegex = /(_\{[^}]+\}|_[a-zA-Z0-9α-ωΑ-Ω]+|\^\{[^}]+\}|\^[a-zA-Z0-9α-ωΑ-Ω+-]+)/g;
  const parts = cleaned.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('_{') && part.endsWith('}')) {
      return (
        <sub key={`${keyPrefix}-${idx}`} className="text-[0.75em] leading-none">
          {part.slice(2, -1)}
        </sub>
      );
    }
    if (part.startsWith('_') && part.length > 1) {
      return (
        <sub key={`${keyPrefix}-${idx}`} className="text-[0.75em] leading-none">
          {part.slice(1)}
        </sub>
      );
    }
    if (part.startsWith('^{') && part.endsWith('}')) {
      return (
        <sup key={`${keyPrefix}-${idx}`} className="text-[0.75em] leading-none">
          {part.slice(2, -1)}
        </sup>
      );
    }
    if (part.startsWith('^') && part.length > 1) {
      return (
        <sup key={`${keyPrefix}-${idx}`} className="text-[0.75em] leading-none">
          {part.slice(1)}
        </sup>
      );
    }

    return <React.Fragment key={`${keyPrefix}-${idx}`}>{part}</React.Fragment>;
  });
}

function parseInline(text: string): React.ReactNode[] {
  const safeText = normalizeToString(text);
  // Split by **bold**, `code`, or $inline math$
  const parts = safeText.split(/(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$)/g);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-neutral-950">
          {renderMathTokens(part.slice(2, -2), `b-${idx}`)}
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
      return (
        <span
          key={idx}
          className="font-serif text-[1.03em] tracking-normal text-neutral-950"
        >
          {renderMathTokens(part.slice(1, -1), `m-${idx}`)}
        </span>
      );
    }

    return (
      <React.Fragment key={idx}>
        {renderMathTokens(part, `t-${idx}`)}
      </React.Fragment>
    );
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
          return (
            <div
              key={i}
              className="my-2 overflow-x-auto border-l-2 border-red-600 bg-neutral-50 px-4 py-2.5 font-serif text-base text-neutral-950"
            >
              {renderMathTokens(line.slice(2, -2), `disp-${i}`)}
            </div>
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
