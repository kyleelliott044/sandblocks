import React from 'react';
import katex from 'katex';

const CURRENCY_TOKEN = '__USD_DOLLAR__';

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

/** Protects currency amounts like $2, $10, or $1,200.50 so $ isn't parsed as a LaTeX math delimiter */
function protectCurrencyDollars(text: string): string {
  return text
    .replace(/\\\$(?=\d)/g, CURRENCY_TOKEN)
    .replace(/(^|[^\\$])\$(?=\d[\d,.]*(?:\s|[.,;:?!)\]"'—–-]|$))/g, `$1${CURRENCY_TOKEN}`);
}

function restoreCurrencyDollars(text: string): string {
  return text.split(CURRENCY_TOKEN).join('$');
}

/** Strips stray \text{...} / \\text{...} macros in prose while preserving inner $...$ math */
function unwrapProseTextMacros(input: string): string {
  let result = '';
  let i = 0;

  while (i < input.length) {
    const rest = input.slice(i);
    const match = rest.match(/^\\{1,2}text\{/);
    if (match) {
      let depth = 1;
      let j = i + match[0].length;
      while (j < input.length && depth > 0) {
        if (input[j] === '{') depth++;
        else if (input[j] === '}') depth--;
        j++;
      }
      if (depth === 0) {
        const inner = input.slice(i + match[0].length, j - 1);
        result += unwrapProseTextMacros(inner);
        i = j;
        continue;
      }
    }
    result += input[i];
    i++;
  }

  return result;
}

/** Converts standard LaTeX \(...\) and \[...\] delimiters into $...$ and $$...$$ */
function normalizeMathDelimiters(text: string): string {
  const withDollarDelimiters = text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner) => `\n$$${inner.trim()}$$\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, inner) => `$${inner.trim()}$`);

  return unwrapProseTextMacros(withDollarDelimiters);
}

/** Normalizes raw ASCII/Unicode math and over-escaped backslashes into valid LaTeX */
function toValidLatex(expr: string): string {
  const restored = restoreCurrencyDollars(expr);
  const unescapedCommands = restored
    .replace(/\\\\([a-zA-Z]+)/g, '\\$1')
    .replace(/\\\\([|{}[\]().,;:! ])/g, '\\$1');

  return unescapedCommands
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
    .replace(/Δ/g, '\\Delta ')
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
    return restoreCurrencyDollars(latex);
  }
}

/** Deterministic pre-pass for legacy/un-delimited math in cached text */
function autoWrapLegacyMath(text: string): string {
  // If the entire string is an un-delimited formula line (contains '=' and LaTeX commands like \frac, \times, \Delta, \ )
  // wrap the whole equation cleanly in $...$ so left-hand labels like "Real\ GDP =" and "%\\Delta GDP =" render inside KaTeX
  if (!text.includes('$') && !text.includes(CURRENCY_TOKEN)) {
    const hasEquals = text.includes('=');
    const hasLatexMacro = /\\{1,2}(?:frac|dfrac|tfrac|times|cdot|Delta|Sigma|Omega|alpha|beta|gamma|theta|lambda|mu|sigma|sqrt|sum|prod|int|le|ge|neq|approx|to|implies|iff| )/.test(
      text
    );
    const sentenceEnders = (text.match(/[.!?]\s+[A-Z]/g) || []).length;

    if (hasEquals && hasLatexMacro && sentenceEnders === 0 && text.length < 180) {
      // Wrap multi-word plain labels on the LHS/RHS in \text{...} so KaTeX keeps spaces between words
      const withTextLabels = text
        .replace(/\\{1,2} /g, ' ')
        .replace(/\\{1,2}Delta\b/g, '\\Delta ')
        .replace(/\b([A-Z][a-z]+(?:\s+[A-Za-z]+)+)\b/g, '\\text{$1}');
      return `$${withTextLabels}$`;
    }
  }

  // Wrap any bare LaTeX commands outside $...$ (including \\Delta, \\sqrt{9}, \\mathbf{u})
  let out = text
    .split(/(\$\$[\s\S]+?\$\$|\$[^$]+\$)/g)
    .map((seg) => {
      if (seg.startsWith('$')) return seg;
      return seg
        .replace(/\\{1,2} (?=[A-Za-z0-9])/g, ' ')
        .replace(
          /(\\{1,2}(?:sqrt|frac|dfrac|tfrac|mathbf|vec|hat|bar|tilde|overline|underline|langle|rangle|Delta|Sigma|Gamma|Theta|Lambda|Omega|alpha|beta|gamma|delta|theta|lambda|mu|sigma|omega|pi|sum|prod|int|infty|cdot|times|pm|mp|leq|geq|neq|approx|equiv|in|notin|subset|cup|cap|mathbb|mathcal|operatorname)(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*)/g,
          '$$$1$$'
        );
    })
    .join('');

  if (out.includes('$')) return out;

  const strippedMathFuncs = out
    .replaceAll(CURRENCY_TOKEN, '')
    .replace(
      /(?:cos|sin|tan|sec|csc|cot|log|ln|exp|det|tr|dim|rank|nullity|proj|span|Nul|Col|Row|diag|max|min)(?![a-zA-Z])/gi,
      ''
    );
  const hasProseWords = /[a-zA-Z]{2,}/.test(strippedMathFuncs);
  const hasMathStructure = /[=<>⊥⇔→∑∏∫√·×]|\|\||_\{|\^\{|\)\s*\//.test(out);

  if (!hasProseWords && hasMathStructure) {
    return `$${out}$`;
  }

  out = out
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

  const segments = out.split(/(\$[^$]+\$)/g);
  out = segments
    .map((seg) => {
      if (seg.startsWith('$') && seg.endsWith('$')) return seg;
      return seg.replace(
        /([a-zA-Zα-ωΑ-Ω0-9_^{}|\\]+(?:[_^·⊥⇔]\s*[a-zA-Zα-ωΑ-Ω0-9_^{}|\\]+)+|[∑∏∫][^,.;:!?]*)/g,
        (match) => {
          if (match.includes(CURRENCY_TOKEN)) return match;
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
  const normalized = protectCurrencyDollars(
    normalizeMathDelimiters(normalizeToString(text))
  );
  const safeText = autoWrapLegacyMath(normalized);
  const parts = safeText.split(/(\*\*[^*]+\*\*|`[^`]+`|\$\$[\s\S]+?\$\$|\$[^$]+\$)/g);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-neutral-950">
          {parseInline(restoreCurrencyDollars(part.slice(2, -2)))}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="border border-neutral-200 bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-red-700"
        >
          {restoreCurrencyDollars(part.slice(1, -1))}
        </code>
      );
    }
    if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
      const html = renderKatexHtml(part.slice(2, -2), false);
      return (
        <span
          key={idx}
          className="inline-block align-baseline text-neutral-950"
          dangerouslySetInnerHTML={{ __html: html }}
        />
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

    return <React.Fragment key={idx}>{restoreCurrencyDollars(part)}</React.Fragment>;
  });
}

export default function FormattedText({
  content,
  inline = false,
}: {
  content: unknown;
  inline?: boolean;
}) {
  const safeContent = normalizeMathDelimiters(normalizeToString(content));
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
