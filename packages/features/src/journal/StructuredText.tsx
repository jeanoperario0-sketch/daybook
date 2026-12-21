import { flattenText } from '@daybook/core';
import { SNIPPET_MARK_END, SNIPPET_MARK_START } from '@daybook/repositories';
import type { ReactNode } from 'react';
import { parseBlocks, renderInline } from './structured-text-parse';

const withBreaks = (lines: string[]) =>
  lines.flatMap((line, index) =>
    index === 0 ? renderInline(line) : [<br key={`br${index}`} />, ...renderInline(line)],
  );

/** Reading view of an entry body. */
export function StructuredText({ body }: { body: string }) {
  return (
    <div className="journal-prose">
      {parseBlocks(body).map((block, index) => {
        switch (block.kind) {
          case 'heading': {
            const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4';
            return <Tag key={index}>{renderInline(block.text)}</Tag>;
          }
          case 'bullet':
            return (
              <ul key={index}>
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          case 'number':
            return (
              <ol key={index}>
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          case 'quote':
            return <blockquote key={index}>{withBreaks(block.lines)}</blockquote>;
          case 'paragraph':
            return <p key={index}>{withBreaks(block.lines)}</p>;
        }
      })}
    </div>
  );
}

/** A search snippet with matched words highlighted. */
export function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  // The search index holds the raw body, so drop markup here; the match markers survive.
  let rest = flattenText(text);
  let key = 0;
  for (;;) {
    const start = rest.indexOf(SNIPPET_MARK_START);
    if (start === -1) break;
    const end = rest.indexOf(SNIPPET_MARK_END, start);
    if (end === -1) break;
    parts.push(rest.slice(0, start));
    parts.push(
      <mark key={key++} className="rounded-sm bg-highlight px-0.5 text-foreground">
        {rest.slice(start + 1, end)}
      </mark>,
    );
    rest = rest.slice(end + 1);
  }
  parts.push(rest.replaceAll(SNIPPET_MARK_START, '').replaceAll(SNIPPET_MARK_END, ''));
  return <>{parts}</>;
}
