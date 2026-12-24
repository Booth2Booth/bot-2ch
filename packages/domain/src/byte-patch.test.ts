import { describe, expect, it } from 'vitest';
import { isPatchable, MAX_SPANS, overwritten, PLAIN_BYTES, spansOf } from './byte-patch';
import type { Patch } from './byte-patch';

const patch = (start: number, end: number, ...lead: readonly number[]): Patch => ({ start, end, lead: Uint8Array.from(lead) });
const ones = (length: number) => new Uint8Array(length).fill(1);

describe('overwritten', () => {
  const PATCHES = [patch(2, 6, 7, 8), patch(6, 7), patch(9, 12, 9)];
  const WHOLE = [1, 1, 7, 8, 0, 0, 0, 1, 1, 9, 0, 0, 1, 1];

  it('writes the lead of each patch, then zeros, and leaves the rest', () => {
    expect([...overwritten(ones(14), 0, PATCHES)]).toEqual(WHOLE);
  });

  it('writes the same bytes however the file is cut', () => {
    for (let from = 0; from < WHOLE.length; from = from + 1) {
      for (let to = from; to <= WHOLE.length; to = to + 1) {
        expect([...overwritten(ones(to - from), from, PATCHES)]).toEqual(WHOLE.slice(from, to));
      }
    }
  });

  it('hands back a chunk that no patch touches, and never writes to the one it was given', () => {
    const chunk = ones(2);
    expect(overwritten(chunk, 7, PATCHES)).toBe(chunk);

    const touched = ones(4);
    overwritten(touched, 0, PATCHES);
    expect([...touched]).toEqual([1, 1, 1, 1]);
  });
});

describe('isPatchable', () => {
  it.each([
    ['nothing', [], true],
    ['patches side by side', [patch(0, 4), patch(4, 10)], true],
    ['patches out of order', [patch(4, 10), patch(0, 4)], false],
    ['patches that overlap', [patch(0, 5), patch(4, 10)], false],
    ['a patch past the end', [patch(4, 11)], false],
    ['a patch before the start', [patch(-1, 3)], false],
    ['a lead longer than its patch', [patch(0, 1, 1, 2)], false],
  ])('answers %s', (_name, patches, expected) => {
    expect(isPatchable(patches, 10)).toBe(expected);
  });
});

describe('spansOf', () => {
  const FAR = 100 * PLAIN_BYTES;
  const head = patch(10, 20);
  const tail = patch(FAR, FAR + 10);

  it('is one plain span without a patch in the range', () => {
    expect(spansOf([head, tail], { offset: 20, length: FAR - 20 })).toEqual([{ start: 20, end: FAR, patches: [] }]);
  });

  it('keeps long stretches apart from the patched ones', () => {
    expect(spansOf([head, tail], { offset: 0, length: FAR + 100 })).toEqual([
      { start: 0, end: 20, patches: [head] },
      { start: 20, end: FAR, patches: [] },
      { start: FAR, end: FAR + 100, patches: [tail] },
    ]);
  });

  it('cuts a patched span to the range', () => {
    expect(spansOf([head], { offset: 12, length: 3 })).toEqual([{ start: 12, end: 15, patches: [head] }]);
  });

  it('joins patches that stand closer than a stretch worth its own read', () => {
    const near = patch(20 + PLAIN_BYTES - 1, 20 + PLAIN_BYTES);
    const apart = patch(20 + PLAIN_BYTES, 21 + PLAIN_BYTES);

    expect(spansOf([head, near], { offset: 0, length: near.end })).toEqual([{ start: 0, end: near.end, patches: [head, near] }]);
    expect(spansOf([head, apart], { offset: 0, length: apart.end })).toHaveLength(3);
  });

  it('ends with a plain span when enough follows', () => {
    expect(spansOf([head], { offset: 0, length: 20 + PLAIN_BYTES })).toEqual([
      { start: 0, end: 20, patches: [head] },
      { start: 20, end: 20 + PLAIN_BYTES, patches: [] },
    ]);
  });

  it('reads the longest stretches on their own when there are too many', () => {
    const starts = Array.from({ length: 80 }, (_, index) => (index * 3 + (index > 50 ? 100 : 0) + (index > 11 ? 40 : 0)) * PLAIN_BYTES);
    const spans = spansOf(
      starts.map((start) => patch(start, start + 1)),
      { offset: 0, length: 400 * PLAIN_BYTES },
    );

    expect(spans.length).toBeLessThanOrEqual(MAX_SPANS);
    expect(spans.map(({ start }) => start)).toEqual([0, ...spans.slice(0, -1).map(({ end }) => end)]);
    for (const index of [12, 51]) expect(spans).toContainEqual({ start: (starts[index - 1] ?? 0) + 1, end: starts[index], patches: [] });
  });

  it('reads a stretch before the first patch on its own from the same length, wherever the range starts', () => {
    const spans = (before: number) => spansOf([patch(FAR, FAR + 1)], { offset: FAR - before, length: before + 1 }).length;

    expect([spans(PLAIN_BYTES), spans(PLAIN_BYTES - 1)]).toEqual([2, 1]);
  });

  it('never makes more than the bound, and covers the range in order', () => {
    const many = Array.from({ length: 5000 }, (_, index) => patch(index * 2 * PLAIN_BYTES, index * 2 * PLAIN_BYTES + 1));
    const length = 10_000 * PLAIN_BYTES;
    const spans = spansOf(many, { offset: 0, length });

    expect(spans.length).toBeLessThanOrEqual(MAX_SPANS);
    expect(spans.map(({ start }) => start)).toEqual([0, ...spans.slice(0, -1).map(({ end }) => end)]);
    expect(spans.at(-1)?.end).toBe(length);
    expect(spans.flatMap(({ patches }) => patches)).toHaveLength(5000);
  });
});
