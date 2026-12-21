import type { ReactNode } from 'react';

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'bullet' | 'number'; items: string[] }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'paragraph'; lines: string[] };

/** Splits structured text into blocks. Never produces HTML: the renderer builds React elements. */
export const parseBlocks = (body: string): Block[] => {
  const blocks: Block[] = [];
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const last = blocks.at(-1);
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const number = /^\d+[.)]\s+(.*)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (line.trim() === '') {
      blocks.push({ kind: 'paragraph', lines: [] });
    } else if (heading) {
      blocks.push({ kind: 'heading', level: heading[1]!.length as 1 | 2 | 3, text: heading[2]! });
    } else if (bullet || number) {
      const kind = bullet ? 'bullet' : 'number';
      const text = (bullet ?? number)![1]!;
      if (last?.kind === kind) last.items.push(text);
      else blocks.push({ kind, items: [text] });
    } else if (quote) {
      if (last?.kind === 'quote') last.lines.push(quote[1]!);
      else blocks.push({ kind: 'quote', lines: [quote[1]!] });
    } else if (last?.kind === 'paragraph' && last.lines.length > 0) {
      last.lines.push(line);
    } else {
      blocks.push({ kind: 'paragraph', lines: [line] });
    }
  }
  return blocks.filter((block) => block.kind !== 'paragraph' || block.lines.length > 0);
};

/** `**bold**` and `*italic*` as React elements. */
export const renderInline = (text: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|\*(?!\s)(.+?)\*/g;
  let index = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > index) nodes.push(text.slice(index, match.index));
    nodes.push(
      match[1] !== undefined ? (
        <strong key={key++}>{match[1]}</strong>
      ) : (
        <em key={key++}>{match[2]}</em>
      ),
    );
    index = match.index + match[0].length;
  }
  if (index < text.length) nodes.push(text.slice(index));
  return nodes;
};
