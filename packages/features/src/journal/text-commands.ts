/** Formatting for the structured-text editor: pure functions over the text and the selection. */

export interface TextState {
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

export type LineStyle = 'heading' | 'bullet' | 'number' | 'quote';
export type InlineStyle = 'bold' | 'italic';

const LINE_PREFIX: Record<LineStyle, RegExp> = {
  heading: /^#{1,3}\s+/,
  bullet: /^[-*]\s+/,
  number: /^\d+[.)]\s+/,
  quote: /^>\s?/,
};

const ANY_PREFIX = /^(#{1,3}\s+|[-*]\s+|\d+[.)]\s+|>\s?)/;

/** Toggles a block style on every line the selection touches. */
export const toggleLineStyle = (state: TextState, style: LineStyle): TextState => {
  const { value, start, end } = state;
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(lineStart, lineEnd).split('\n');
  const removing = lines.every((line) => LINE_PREFIX[style].test(line) || line.trim() === '');
  const next = lines.map((line, index) => {
    if (removing) return line.replace(LINE_PREFIX[style], '');
    if (line.trim() === '' && lines.length > 1) return line;
    const bare = line.replace(ANY_PREFIX, '');
    const prefix = { heading: '# ', bullet: '- ', number: `${index + 1}. `, quote: '> ' }[style];
    return prefix + bare;
  });
  const replaced = next.join('\n');
  const result = value.slice(0, lineStart) + replaced + value.slice(lineEnd);
  if (lines.length === 1) {
    const shift = replaced.length - (lineEnd - lineStart);
    const caret = Math.max(lineStart, end + shift);
    return { value: result, start: Math.max(lineStart, start + shift), end: caret };
  }
  return { value: result, start: lineStart, end: lineStart + replaced.length };
};

/** Wraps the selection in `**` or `*`, or unwraps it if already wrapped. With no selection, inserts the pair. */
export const toggleInlineStyle = (state: TextState, style: InlineStyle): TextState => {
  const mark = style === 'bold' ? '**' : '*';
  const { value, start, end } = state;
  const before = value.slice(Math.max(0, start - mark.length), start);
  const after = value.slice(end, end + mark.length);
  const isWrapped =
    before === mark &&
    after === mark &&
    (style === 'bold' || (value[start - 2] !== '*' && value[end + 1] !== '*'));
  if (isWrapped) {
    return {
      value:
        value.slice(0, start - mark.length) +
        value.slice(start, end) +
        value.slice(end + mark.length),
      start: start - mark.length,
      end: end - mark.length,
    };
  }
  return {
    value: value.slice(0, start) + mark + value.slice(start, end) + mark + value.slice(end),
    start: start + mark.length,
    end: end + mark.length,
  };
};

/** Enter inside a list or quote continues it; Enter on an empty item ends it. Returns null to let the browser handle Enter. */
export const continueBlock = (state: TextState): TextState | null => {
  const { value, start, end } = state;
  if (start !== end) return null;
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const line = value.slice(lineStart, start);
  const match = /^([-*]\s+|(\d+)([.)])\s+|>\s?)/.exec(line);
  if (!match) return null;
  if (line.trim() === match[0].trim()) {
    const cleared = value.slice(0, lineStart) + value.slice(start);
    return { value: cleared, start: lineStart, end: lineStart };
  }
  const prefix = match[2]
    ? `${Number(match[2]) + 1}${match[3]} `
    : match[1]!.startsWith('>')
      ? '> '
      : match[1]!;
  const insert = `\n${prefix}`;
  return {
    value: value.slice(0, start) + insert + value.slice(end),
    start: start + insert.length,
    end: start + insert.length,
  };
};
