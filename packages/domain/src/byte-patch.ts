// Overwrites parts of a file without changing its length, so that every position in it (and every Range) stays valid.

import { touching } from './touching';

/** [start, end) becomes `lead`, then zeros. */
export type Patch = { readonly start: number; readonly end: number; readonly lead: Uint8Array };

/** A stretch of the file to read in one go, with the patches that touch it. */
export type PatchSpan = { readonly start: number; readonly end: number; readonly patches: readonly Patch[] };

const NO_LEAD = new Uint8Array(0);

export const zeros = (start: number, end: number): Patch => ({ start, end, lead: NO_LEAD });

/** Whether the patches are in order, apart from each other and inside a file of `size` bytes: what the rest here relies on. */
export const isPatchable = (patches: readonly Patch[], size: number): boolean => {
  let from = 0;
  for (const { start, end, lead } of patches) {
    if (start < from || end > size || start + lead.length > end) return false;
    from = end;
  }
  return true;
};

/** `chunk`, which stands at `at` in the file, with the patches applied. */
export const overwritten = (chunk: Uint8Array, at: number, patches: readonly Patch[]): Uint8Array => {
  const touched = touching(patches, at, at + chunk.length);
  if (touched.length === 0) return chunk;
  const copy = Uint8Array.from(chunk);
  for (const { start, end, lead } of touched) {
    const from = Math.max(start, at);
    copy.fill(0, from - at, end - at);
    copy.set(lead.subarray(from - start, Math.max(from, at + chunk.length) - start), from - at);
  }
  return copy;
};

/** A stretch without a patch is worth a read of its own from this length: the runtime then pipes it without JavaScript. */
export const PLAIN_BYTES = 1024 * 1024;

export const MAX_SPANS = 64;
/** With a plain span at both ends, this many cuts make at most MAX_SPANS spans. */
const MAX_CUTS = MAX_SPANS / 2 - 2;

/** The indexes of the patches that start a new span: the ones after the longest plain stretches. */
const cutsOf = (patches: readonly Patch[]): readonly number[] =>
  patches
    .map(({ start }, index) => ({ index, plain: start - (patches[index - 1]?.end ?? start) }))
    .filter(({ plain }) => plain >= PLAIN_BYTES)
    .toSorted((a, b) => b.plain - a.plain)
    .slice(0, MAX_CUTS)
    .map(({ index }) => index)
    .toSorted((a, b) => a - b);

const plain = (start: number, end: number): PatchSpan => ({ start, end, patches: [] });

/** What to read for `range`, in order: long plain stretches apart from the patched ones. */
export const spansOf = (patches: readonly Patch[], { offset, length }: { readonly offset: number; readonly length: number }): readonly PatchSpan[] => {
  const to = offset + length;
  const touched = touching(patches, offset, to);
  const cuts = cutsOf(touched);
  const stretches = [0, ...cuts].map((first, index): PatchSpan => {
    const group = touched.slice(first, cuts[index]);
    const start = group[0]?.start ?? to;
    const end = group.at(-1)?.end ?? to;
    // A short rest at either end of the range is read with the patches next to it.
    return { start: start - offset < PLAIN_BYTES ? offset : start, end: to - end < PLAIN_BYTES ? to : end, patches: group };
  });
  const ends = [offset, ...stretches.map(({ end }) => end)];
  return ends.flatMap((end, index) => [plain(end, stretches[index]?.start ?? to), ...stretches.slice(index, index + 1)]).filter(({ start, end }) => start < end);
};
