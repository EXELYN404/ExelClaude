'use client';

import { useMemo, useState } from 'react';
import { Highlight, themes } from 'prism-react-renderer';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  language?: string;
  /** Characters to reveal; omit to show everything. */
  visibleChars?: number;
  showLineNumbers?: boolean;
  className?: string;
  maxHeight?: number;
  /** Hides the copy button (live streams are still being written). */
  showCopy?: boolean;
  label?: string;
}

export function CodeBlock({
  code,
  language = 'plain',
  visibleChars,
  showLineNumbers = false,
  className = '',
  maxHeight = 320,
  showCopy = true,
  label,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const shown = useMemo(() => {
    if (typeof visibleChars !== 'number' || visibleChars >= code.length) return code;
    return code.slice(0, Math.max(0, visibleChars));
  }, [code, visibleChars]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`relative overflow-hidden rounded-md border border-white/10 bg-[#0B0B0E] ${className}`}>
      {(label || showCopy) && (
        <div className="flex items-center justify-between gap-2 border-b border-white/5 px-2.5 py-1">
          <span className="truncate font-mono text-[10px] uppercase tracking-wide text-zinc-500">{label ?? language}</span>
          {showCopy && (
            <button
              type="button"
              onClick={copy}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100"
              title="Copy code"
            >
              {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
      )}
      <Highlight theme={themes.vsDark} code={shown} language={language}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre
            className="overflow-auto px-3 py-2 font-mono text-[11px] leading-relaxed"
            style={{ maxHeight, background: 'transparent', margin: 0 }}
          >
            {tokens.map((line, lineIndex) => {
              const lineProps = getLineProps({ line });
              return (
                <div key={lineIndex} {...lineProps} style={{ display: 'flex', gap: 12 }}>
                  {showLineNumbers && (
                    <span className="w-6 shrink-0 select-none text-right text-zinc-600">{lineIndex + 1}</span>
                  )}
                  <span style={{ flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {line.map((token, tokenIndex) => (
                      <span key={tokenIndex} {...getTokenProps({ token })} />
                    ))}
                  </span>
                </div>
              );
            })}
          </pre>
        )}
      </Highlight>
    </div>
  );
}

export default CodeBlock;
