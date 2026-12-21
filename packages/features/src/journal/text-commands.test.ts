import { describe, expect, it } from 'vitest';
import { continueBlock, toggleInlineStyle, toggleLineStyle } from './text-commands';

const at = (value: string, start: number, end = start) => ({ value, start, end });

describe('structured text commands', () => {
  it('toggles a heading on the current line', () => {
    const on = toggleLineStyle(at('Walk\nCoffee', 2), 'heading');
    expect(on.value).toBe('# Walk\nCoffee');
    expect(toggleLineStyle(on, 'heading').value).toBe('Walk\nCoffee');
  });

  it('numbers every selected line and swaps one block style for another', () => {
    const value = 'one\ntwo\nthree';
    expect(toggleLineStyle(at(value, 0, value.length), 'number').value).toBe(
      '1. one\n2. two\n3. three',
    );
    expect(toggleLineStyle(at('- item', 3), 'quote').value).toBe('> item');
  });

  it('wraps and unwraps bold and italic', () => {
    const bold = toggleInlineStyle(at('a quiet day', 2, 7), 'bold');
    expect(bold).toEqual({ value: 'a **quiet** day', start: 4, end: 9 });
    expect(toggleInlineStyle(bold, 'bold').value).toBe('a quiet day');
    expect(toggleInlineStyle(at('x', 1), 'italic')).toEqual({ value: 'x**', start: 2, end: 2 });
  });

  it('continues lists on Enter and ends them on an empty item', () => {
    expect(continueBlock(at('- milk', 6))).toEqual({ value: '- milk\n- ', start: 9, end: 9 });
    expect(continueBlock(at('2. eggs', 7))?.value).toBe('2. eggs\n3. ');
    expect(continueBlock(at('- milk\n- ', 9))).toEqual({ value: '- milk\n', start: 7, end: 7 });
    expect(continueBlock(at('plain', 5))).toBeNull();
  });
});
