import { execFileSync } from 'node:child_process';
import type { Nodes } from 'mdast';
import { describe, expect, it } from 'vitest';
// Only so that `vitest --changed` runs this file when a patch changes.
import '../../../../../patches/micromark.patch?raw';
import '../../../../../patches/micromark-util-subtokenize.patch?raw';
import { digest, read } from './container-lines.fixture';

// The parser is patched (patches/), so there is no other one here to compare with: the digests below are of what the
// parser as published makes of the same texts. A new version of the parser may change them for reasons of its own.

const SHORT: ReadonlyMap<string, string> = new Map([
  ['blockquote', 'quote'],
  ['listItem', 'item'],
  ['footnoteDefinition', 'note'],
  ['paragraph', 'p'],
]);

/** `quote@1-2(p@1-2)`: the blocks and the lines they are on. */
const outline = (node: Nodes): string => {
  const inside = 'children' in node && node.type !== 'paragraph' && node.type !== 'heading' ? `(${node.children.map(outline).join(' ')})` : '';
  return `${SHORT.get(node.type) ?? node.type}@${node.position?.start.line}-${node.position?.end.line}${inside}`;
};

/** mulberry32, as in pre-parse-differential.test.ts. */
const random = (seed: number) => {
  let a = seed;
  return (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const STARTS = ['> ', '>', '- ', '-', '* ', '+ ', '1. ', '2) ', '[^a]: ', '[^b]:', '- [ ] ', ' ', '  ', '    ', '\t', '> > ', '- - '];
const TEXTS = [
  'a',
  'b',
  '',
  '',
  '*a* b',
  '# h',
  '---',
  '===',
  '```',
  '~~~',
  '``` js',
  '|a|b|',
  '|-|-|',
  'a | b',
  '-|-',
  '[a]: b',
  '[a]: b "c',
  '"',
  '[a] [^a]',
  '<div>',
  '</div>',
  '<!--',
  '-->',
  'https://e.test/a',
  'a  ',
  'a\\',
];
const BREAKS = ['\n', '\n', '\r\n', '\r'];

/** Lines that open, continue and leave containers. Half of the texts use a few pieces only, so that they nest. */
const linesOf = (seed: number): string => {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  const few = <T>(items: readonly T[]): readonly T[] => (next() < 0.5 ? items : Array.from({ length: 1 + Math.floor(next() * 4) }, () => pick(items)));
  const [starts, texts, lineBreak] = [few(STARTS), few(TEXTS), pick(BREAKS)];
  const line = (): string => (next() < 0.2 ? '' : `${Array.from({ length: Math.floor(next() * 4) }, () => pick(starts)).join('')}${pick(texts)}`);
  return Array.from({ length: 1 + Math.floor(next() * 16) }, line).join(lineBreak);
};

const KEPT: readonly (readonly [name: string, markdown: string, outline: string])[] = [
  ['a line that goes on with the text of a quote', '> a\nb\n> c\nd', 'root@1-4(quote@1-4(p@1-4))'],
  ['a line without a marker that starts another block', '> a\nb\n# c\nd', 'root@1-4(quote@1-2(p@1-2) heading@3-3 p@4-4)'],
  ['a line that goes on with the text of the inner quote', '> > a\n> b\nc', 'root@1-3(quote@1-3(quote@1-3(p@1-3)))'],
  ['a list that a quote ends, and one after it', '- > a\n- > b\n\n- c', 'root@1-4(list@1-4(item@1-1(quote@1-1(p@1-1)) item@2-2(quote@2-2(p@2-2)) item@4-4(p@4-4)))'],
  ['a list with another marker', '- a\n* b\n+ c', 'root@1-3(list@1-1(item@1-1(p@1-1)) list@2-2(item@2-2(p@2-2)) list@3-3(item@3-3(p@3-3)))'],
  ['containers that end together before blank lines', '- - [^a]: b\n\n\n\nc', 'root@1-5(list@1-1(item@1-1(list@1-1(item@1-1(note@1-1(p@1-1))))) p@5-5)'],
  ['quotes that end together at blank lines', '> - > a\n>\n>\nb', 'root@1-4(quote@1-3(list@1-3(item@1-1(quote@1-1(p@1-1)))) p@4-4)'],
  ['footnotes inside each other by one indent', '[^a]: b\n\n\n\t[^b]: c\n\n\n\t[^c]: d\n\n\n\te\n\nf', 'root@1-12(note@1-10(p@1-1 note@4-10(p@4-4 note@7-10(p@7-7 p@10-10))) p@12-12)'],
  ['footnotes on one line, all but one left by the next', '[^a]: [^b]: [^c]: d\n\n     e\n\n\tf\n\ng', 'root@1-7(note@1-5(note@1-1(note@1-1(p@1-1)) p@3-3 p@5-5) p@7-7)'],
  ['footnotes around a list', '[^a]: [^b]: - [^c]: d\n\n\te\n\n\t\tf\n\ng', 'root@1-7(note@1-5(note@1-5(list@1-1(item@1-1(note@1-1(p@1-1))) p@3-3 p@5-5)) p@7-7)'],
  ['footnotes left and opened again', '[^a]: [^b]: c\n\n[^c]: d\n\n\t[^d]: e\n\n\tf', 'root@1-7(note@1-1(note@1-1(p@1-1)) note@3-7(p@3-3 note@5-7(p@5-5 p@7-7)))'],
  ['footnotes with nothing in them, left by a short indent', '\n[^c]:[^c]:\n\t c\n', 'root@1-4(note@2-3(note@2-2() p@3-3))'],
];

const textsFrom = (first: number, count: number): readonly string[] => Array.from({ length: count }, (_, index) => linesOf(first + index));

const PRODUCTION = `
import { json } from 'node:stream/consumers';
import { digest } from './container-lines.fixture.ts';
process.stdout.write(digest(await json(process.stdin)));
`;

/** Vitest loads the parser's development build. A Node of its own loads the one that the Worker and the browser get. */
const digestInProduction = (texts: readonly string[]): string => {
  const { NODE_OPTIONS: _conditions, ...env } = process.env;
  return execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', PRODUCTION], { cwd: import.meta.dirname, env, input: JSON.stringify(texts), encoding: 'utf8' });
};

describe('lines in containers', () => {
  it.each([
    [0, '90922daed85a341c'],
    [300, 'a8a9f1645731c2cb'],
    [600, 'a4a8a129da4459b8'],
    [900, 'abcc650b40625c02'],
    [1200, 'e386ff7ce531944a'],
    [1500, '88dd03a49551f0d7'],
    [1800, 'c505255fc5c53aa8'],
    [2100, '0a2a4a22eae214ce'],
    [2400, '18f412458b9dff24'],
    [2700, '91cb1d3039a534c9'],
  ])('are read as the published parser reads them (300 texts after %i)', (before, expected) => {
    expect(digest(textsFrom(before, 300))).toBe(expected);
  });

  it.each(KEPT)('keeps %s', (_name, markdown, expected) => {
    expect(outline(read(markdown).tree)).toBe(expected);
  });

  it('are read the same by the production build of the parser', () => {
    const texts = [...KEPT.map(([, markdown]) => markdown), ...textsFrom(0, 900)];

    expect(digestInProduction(texts)).toBe(digest(texts));
  });
});
