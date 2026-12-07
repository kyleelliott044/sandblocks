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

/** Converts common LaTeX macros into clean Unicode symbols before rendering */
function cleanLatexCommands(expr: string): string {
  return expr
    .replace(/\\sum/g, '∑')
    .replace(/\\prod/g, '∏')
    .replace(/\\int/g, '∫')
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
function renderSubSup(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex = /(_\{[^}]+\}|_[a-zA-Z0-9α-ωΑ-Ω]+|\^\{[^}]+\}|\^[a-zA-Z0-9α-ωΑ-Ω+-]+)/g;
  const parts = text.split(tokenRegex);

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

/** Stacked fraction component with horizontal fraction bar */
function StackedFraction({
  numerator,
  denominator,
  keyPrefix,
}: {
  numerator: string;
  denominator: string;
  keyPrefix: string;
}) {
  return (
    <span className="mx-1 inline-flex flex-col items-center align-middle text-[0.88em] leading-tight">
      <span className="border-b border-current px-1 pb-0.5 text-center">
        {renderSubSup(numerator.trim(), `${keyPrefix}-num`)}
      </span>
      <span className="px-1 pt-0.5 text-center">
        {renderSubSup(denominator.trim(), `${keyPrefix}-den`)}
      </span>
    </span>
  );
}

/** Parses fractions (\frac{a}{b}, (a) / (b), (a / b), 1/2) and square roots before sub/superscripts */
function renderMathTokens(raw: string, keyPrefix: string): React.ReactNode[] {
  const cleaned = cleanLatexCommands(raw);

  // Match:
  // 1. \frac{num}{den}
  // 2. \sqrt{expr} or √(expr)
  // 3. (numerator) / (denominator) e.g. (α·β) / (‖α‖‖β‖)
  // 4. (numerator / denominator) inside single parens e.g. (α·β / α·α)
  // 5. Simple numeric/symbolic fraction like 1/2, 1/√2, a/b (excluding dates/URLs)
  const structureRegex =
    /(\\frac\{[^{}]+\}\{[^{}]+\}|\\sqrt\{[^{}]+\}|√\([^()]+\)|\([^()]+\)\s*\/\s*\([^()]+\)|\([^()/]+\s+\/\s+[^()/]+\)|(?<![\w/])(?:[0-9]+|[a-zA-Zα-ωΑ-Ω])\/(?:√?[0-9]+|[a-zA-Zα-ωΑ-Ω])(?![\w/]))/g;

  const segments = cleaned.split(structureRegex);

  return segments.map((seg, idx) => {
    if (!seg) return null;
    const segKey = `${keyPrefix}-${idx}`;

    // 1. \frac{num}{den}
    const latexFrac = seg.match(/^\\frac\{([^{}]+)\}\{([^{}]+)\}$/);
    if (latexFrac) {
      return (
        <StackedFraction
          key={segKey}
          numerator={latexFrac[1]}
          denominator={latexFrac[2]}
          keyPrefix={segKey}
        />
      );
    }

    // 2. \sqrt{expr} or √(expr) -> radical with overline bar
    const sqrtMatch = seg.match(/^(?:\\sqrt\{([^{}]+)\}|√\(([^()]+)\))$/);
    if (sqrtMatch) {
      const inner = sqrtMatch[1] ?? sqrtMatch[2];
      return (
        <span key={segKey} className="inline-flex items-baseline">
          <span className="mr-0.5">√</span>
          <span className="border-t border-current px-0.5">
            {renderSubSup(inner, `${segKey}-sqrt`)}
          </span>
        </span>
      );
    }

    // 3. (numerator) / (denominator)
    const parenPairFrac = seg.match(/^\(([^()]+)\)\s*\/\s*\(([^()]+)\)$/);
    if (parenPairFrac) {
      return (
        <StackedFraction
          key={segKey}
          numerator={parenPairFrac[1]}
          denominator={parenPairFrac[2]}
          keyPrefix={segKey}
        />
      );
    }

    // 4. (numerator / denominator) -> wrapped in outer parentheses with stacked fraction inside
    const singleParenFrac = seg.match(/^\(([^()/]+)\s+\/\s+([^()/]+)\)$/);
    if (singleParenFrac) {
      return (
        <span key={segKey} className="inline-flex items-center">
          <span>(</span>
          <StackedFraction
            numerator={singleParenFrac[1]}
            denominator={singleParenFrac[2]}
            keyPrefix={segKey}
          />
          <span>)</span>
        </span>
      );
    }

    // 5. Simple token fraction like 1/2 or 1/√2
    const simpleFrac = seg.match(/^([0-9]+|[a-zA-Zα-ωΑ-Ω])\/(√?[0-9]+|[a-zA-Zα-ωΑ-Ω])$/);
    if (simpleFrac) {
      return (
        <StackedFraction
          key={segKey}
          numerator={simpleFrac[1]}
          denominator={simpleFrac[2]}
          keyPrefix={segKey}
        />
      );
    }

    return (
      <React.Fragment key={segKey}>
        {renderSubSup(seg, segKey)}
      </React.Fragment>
    );
  });
}

function parseInline(text: string): React.ReactNode[] {
  const safeText = normalizeToString(text);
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
