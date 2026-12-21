import { describe, expect, it } from 'vitest';
import {
  excerpt,
  flattenText,
  isBlankContent,
  normalizeTagName,
  normalizeTagNames,
  plainText,
  wordCount,
} from './journal';

describe('journal helpers', () => {
  it('normalizes tag names', () => {
    expect(normalizeTagName('  #Morning   pages ')).toBe('Morning pages');
    expect(normalizeTagNames(['Travel', 'travel', ' ', '#Work', 'TRAVEL'])).toEqual([
      'Travel',
      'Work',
    ]);
  });

  it('strips structured-text markup', () => {
    const body = '# Day out\n- **Coffee** with *Ana*\n1. Walk\n> Quiet morning';
    expect(plainText(body)).toBe('Day out\nCoffee with Ana\nWalk\nQuiet morning');
    expect(wordCount(body)).toBe(8);
  });

  it('flattens structured text into one readable line', () => {
    expect(flattenText('# Morning\nIce on the **water**.\n\n- Sprouts\n- Leeks\n> Quiet')).toBe(
      'Morning · Ice on the water. Sprouts · Leeks · Quiet',
    );
    expect(flattenText('finally *found* it, 5 * 3')).toBe('finally found it, 5 * 3');
  });

  it('cuts excerpts at a word boundary', () => {
    expect(excerpt('one two three four five six', 14)).toBe('one two three…');
    expect(excerpt('short')).toBe('short');
  });

  it('detects blank content', () => {
    expect(isBlankContent({ title: ' ', body: '\n' })).toBe(true);
    expect(isBlankContent({ title: '', body: 'x' })).toBe(false);
  });
});
