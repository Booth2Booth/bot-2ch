import { describe, expect, it } from 'vitest';

import { stripControls, terminalText } from './terminal-text.ts';

const char = (code: number): string => String.fromCodePoint(code);

describe('stripControls', () => {
  it.each([
    ['NUL', 0x00],
    ['ESC', 0x1b],
    ['LF', 0x0a],
    ['CR', 0x0d],
    ['US, the last of C0', 0x1f],
    ['DEL', 0x7f],
    ['PAD, the first of C1', 0x80],
    ['CSI', 0x9b],
    ['APC, the last of C1', 0x9f],
    ['ALM', 0x061c],
    ['LRM', 0x200e],
    ['RLM', 0x200f],
    ['LS', 0x2028],
    ['PS', 0x2029],
    ['LRE', 0x202a],
    ['RLO', 0x202e],
    ['LRI', 0x2066],
    ['PDI', 0x2069],
  ])('drops %s', (_name, code) => {
    expect(stripControls(`a${char(code)}b${char(code)}c`)).toBe('abc');
  });

  it('keeps every other character', () => {
    const text = ` ~${char(0xa0)}日本語${char(0x200d)}${char(0x202f)}${char(0x2065)}${char(0x206a)}é😀`;
    expect(stripControls(text)).toBe(text);
  });
});

describe('terminalText', () => {
  it('keeps a text of the limit as it is', () => {
    expect(terminalText('abcd', 4)).toBe('abcd');
  });

  it('cuts a longer one and says so', () => {
    expect(terminalText('abcde', 4)).toBe('abcd…');
  });

  it('counts what is left without the controls, and cuts no character in half', () => {
    expect(terminalText(`${char(0x1b)}😀😀😀`, 2)).toBe('😀😀…');
    expect(terminalText(`${char(0x1b)}abcd`, 4)).toBe('abcd');
  });
});
