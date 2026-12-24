import { describe, expect, it } from 'vitest';
import { scanBytes } from '../byte-scan.fixture';
import { ascii, latin1 } from './image.fixture';
import { PLAIN_BYTES } from '../byte-patch';
import { bytes, copy, cut, layoutOf, MAX_PARTS, spansOfLayout } from './layout';
import type { Piece, PieceScan } from './layout';

const FILE = ascii('0123456789');

const scanOf = function* (pieces: Iterable<Piece>, understood = true): PieceScan {
  yield { at: 0, length: 1 };
  yield* pieces;
  return understood;
};

const layout = (...pieces: readonly Piece[]) => scanBytes(layoutOf(scanOf(pieces)), FILE) ?? { kept: [], tail: ascii('REFUSED'), length: 0 };

describe('layoutOf', () => {
  it('joins the parts that lie side by side', () => {
    expect(layout(copy(0, 2), copy(2, 4), copy(6, 7))).toEqual({
      kept: [
        { start: 0, end: 4, before: ascii('') },
        { start: 6, end: 7, before: ascii('') },
      ],
      tail: ascii(''),
      length: 5,
    });
  });

  it('puts new bytes before the part they come before, or at the end', () => {
    expect(layout(copy(0, 2), bytes(ascii('ab')), bytes(ascii('c')), copy(2, 4), bytes(ascii('z')))).toEqual({
      kept: [
        { start: 0, end: 2, before: ascii('') },
        { start: 2, end: 4, before: ascii('abc') },
      ],
      tail: ascii('z'),
      length: 8,
    });
  });

  it('leaves out an empty part', () => {
    expect(layout(copy(0, 2), copy(5, 5)).kept).toHaveLength(1);
  });

  it('is undefined for an image that was not understood', () => {
    expect(scanBytes(layoutOf(scanOf([copy(0, 2)], false)), FILE)).toBeUndefined();
  });

  it('gives up on an image cut into too many parts', () => {
    const parts = (count: number) => Array.from({ length: count }, (_, index) => copy(index * 2, index * 2 + 1));

    expect(layout(...parts(MAX_PARTS)).kept).toHaveLength(MAX_PARTS);
    expect(scanBytes(layoutOf(scanOf(parts(MAX_PARTS + 1))), FILE)).toBeUndefined();
  });

  it('gives up on an image with too many new parts, not counting empty ones', () => {
    const added = (count: number) => [...Array.from({ length: count }, () => bytes(ascii('a'))), bytes(ascii(''))];

    expect(layout(...added(MAX_PARTS)).tail).toHaveLength(MAX_PARTS);
    expect(scanBytes(layoutOf(scanOf(added(MAX_PARTS + 1))), FILE)).toBeUndefined();
  });
});

describe('spansOfLayout', () => {
  const LONG = PLAIN_BYTES + 2;
  const spans = (...pieces: readonly Piece[]) => spansOfLayout(layout(...pieces));

  it('leaves the inside of a long part to the runtime; its first and last byte carry what is put around it', () => {
    expect(spans(copy(3, 9), bytes(ascii('ab')), copy(20, 20 + LONG), copy(40 + LONG, 50 + LONG))).toEqual([
      { start: 3, end: 21, plain: false },
      { start: 21, end: 19 + LONG, plain: true },
      { start: 19 + LONG, end: 50 + LONG, plain: false },
    ]);
  });

  it('is one span when no part is long', () => {
    expect(spans(copy(3, 9), copy(20, 19 + LONG))).toEqual([{ start: 3, end: 19 + LONG, plain: false }]);
  });

  it('reads nothing for an image that keeps nothing', () => {
    expect(spans()).toEqual([{ start: 0, end: 0, plain: false }]);
  });

  it('ends with the last byte of a long part at the end', () => {
    expect(spans(copy(0, LONG), bytes(ascii('z')))).toEqual([
      { start: 0, end: 1, plain: false },
      { start: 1, end: LONG - 1, plain: true },
      { start: LONG - 1, end: LONG, plain: false },
    ]);
  });

  it('gives the whole image when its spans are read one after another', () => {
    const file = Uint8Array.from({ length: 2 * LONG + 90 }, (_, index) => index % 251);
    const made = layout(copy(0, 5), bytes(ascii('ab')), copy(9, 9 + LONG), bytes(ascii('c')), copy(30 + LONG, 30 + 2 * LONG), bytes(ascii('z')));
    const read = spansOfLayout(made).map(({ start, end, plain }) => (plain ? file.subarray(start, end) : cut(file.subarray(start, end), start, made)));

    expect(Buffer.concat(read).equals(Buffer.from(cut(file, 0, made)))).toBe(true);
    expect(cut(file, 0, made)).toHaveLength(made.length);
  });
});

describe('cut', () => {
  const LAYOUT = layout(copy(1, 3), bytes(ascii('ab')), copy(4, 6), copy(8, 9), bytes(ascii('z')));
  const WHOLE = '12ab458z';

  it('gives the kept parts with the new bytes between them', () => {
    expect(latin1(cut(FILE, 0, LAYOUT))).toBe(WHOLE);
  });

  it('hands on a chunk of one part without a copy, and nothing of a chunk that is dropped', () => {
    const chunk = FILE.subarray(4, 6);

    expect(cut(chunk, 4, layout(copy(3, 9))).buffer).toBe(FILE.buffer);
    expect(cut(chunk, 4, layout(copy(0, 2)))).toEqual(ascii(''));
  });

  it('gives the same bytes however the file is cut', () => {
    for (let first = 0; first <= FILE.length; first = first + 1) {
      for (let second = first; second <= FILE.length; second = second + 1) {
        const chunks = [cut(FILE.subarray(0, first), 0, LAYOUT), cut(FILE.subarray(first, second), first, LAYOUT), cut(FILE.subarray(second), second, LAYOUT)];
        expect(chunks.map(latin1).join('')).toBe(WHOLE);
      }
    }
  });
});
