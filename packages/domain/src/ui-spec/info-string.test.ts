import { describe, expect, it } from 'vitest';

import { decodeInfoString } from './info-string';

describe('decodeInfoString', () => {
  it.each([
    ['plain text', 'ui', 'ui'],
    ['a decimal reference', '&#117;i', 'ui'],
    ['a hex reference', 'u&#x69;', 'ui'],
    ['an upper-case X', '&#X75;', 'u'],
    ['seven decimal digits', '&#0000117;', 'u'],
    ['six hex digits', '&#x000075;', 'u'],
    ['eight decimal digits stay text', '&#00000117;', '&#00000117;'],
    ['seven hex digits stay text', '&#x0000075;', '&#x0000075;'],
    ['no semicolon stays text', '&#117', '&#117'],
    ['no digits stay text', '&#;&#x;', '&#;&#x;'],
    ['a named reference stays text', '&amp;', '&amp;'],
    ['an escaped punctuation character', '\\*\\~\\`\\!\\/\\:\\@\\[\\{', '*~`!/:@[{'],
    ['a backslash before a letter stays', '\\u', '\\u'],
    ['an escaped ampersand stops the reference after it', '\\&#117;', '&#117;'],
    ['the highest code point', '&#x10FFFF;', '\u{10FFFF}'],
    ['the highest code point below the surrogates', '&#xD7FF;', '\uD7FF'],
    ['the lowest code point above the surrogates', '&#xE000;', '\uE000'],
    ['one', '&#1;', '\u0001'],
    ['zero', '&#0;', '\uFFFD'],
    ['the first surrogate', '&#xD800;', '\uFFFD'],
    ['the last surrogate', '&#xDFFF;', '\uFFFD'],
    ['past the highest code point', '&#x110000;', '\uFFFD'],
    ['a decimal past the highest code point', '&#9999999;', '\uFFFD'],
  ])('decodes %s', (_name, raw, decoded) => {
    expect(decodeInfoString(raw)).toBe(decoded);
  });
});
