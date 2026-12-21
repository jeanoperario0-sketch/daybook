import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Snippet, StructuredText } from './StructuredText';
import { parseBlocks } from './structured-text-parse';

describe('structured text', () => {
  it('parses headings, lists, quotes and paragraphs', () => {
    expect(parseBlocks('# Day\n\n- a\n- b\n1. one\n> quiet\nline one\nline two')).toEqual([
      { kind: 'heading', level: 1, text: 'Day' },
      { kind: 'bullet', items: ['a', 'b'] },
      { kind: 'number', items: ['one'] },
      { kind: 'quote', lines: ['quiet'] },
      { kind: 'paragraph', lines: ['line one', 'line two'] },
    ]);
  });

  it('renders markup as elements and typed HTML as plain text', () => {
    const html = renderToStaticMarkup(
      <StructuredText body={'**Bold** and *soft*\n\n<img src=x onerror=alert(1)>'} />,
    );
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<em>soft</em>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('highlights search matches without trusting the snippet text', () => {
    const html = renderToStaticMarkup(<Snippet text={'a \u0002gull\u0003 <b>x</b>'} />);
    expect(html).toContain('>gull</mark>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});
