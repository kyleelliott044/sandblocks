import React from 'react';

function parseInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-neutral-950">
          {part.slice(2, -2)}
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
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export default function FormattedText({ content }: { content: string }) {
  if (!content) return null;

  const lines = content.split('\n');

  return (
    <div className="space-y-3 text-sm leading-relaxed text-neutral-800">
      {lines.map((rawLine, i) => {
        const line = rawLine.trim();
        if (!line) return null;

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
