import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { sha256, toHex } from './sha256.ts';

const nodeHex = (text: string): string => createHash('sha256').update(text).digest('hex');

// 55 / 56 bytes: the last length that fits the padding in one block and the first that needs a second; 63 / 64 / 119 / 120 likewise.
const INPUTS: readonly (readonly [string, string])[] = [
  ['empty', ''],
  ['ASCII', 'o/r'],
  ['Japanese', '記録のテスト：プロジェクト'],
  ['55 bytes', 'a'.repeat(55)],
  ['56 bytes', 'a'.repeat(56)],
  ['63 bytes', 'a'.repeat(63)],
  ['64 bytes', 'a'.repeat(64)],
  ['64 bytes of Japanese and ASCII', `${'あ'.repeat(21)}x`],
  ['119 bytes', 'b'.repeat(119)],
  ['120 bytes', 'b'.repeat(120)],
  ['every byte value of a code point', Array.from({ length: 256 }, (_, code) => String.fromCodePoint(code)).join('')],
  ['an astral code point', '𠮷野家🍣'],
  ['1 MiB', 'x'.repeat(1024 * 1024)],
];

describe('sha256', () => {
  it.each(INPUTS)('matches node:crypto for %s', (_, text) => {
    expect(toHex(sha256(text))).toBe(nodeHex(text));
  });

  it('pins the known digest of abc', () => {
    expect(toHex(sha256('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('toHex', () => {
  it('writes each byte as two lowercase hex digits', () => {
    expect(toHex(new Uint8Array([0, 15, 16, 255]))).toBe('000f10ff');
  });
});
