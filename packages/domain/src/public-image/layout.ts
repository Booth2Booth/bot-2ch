import { PLAIN_BYTES } from '../byte-patch';
import type { Need, Scan } from '../byte-scan';
import { concat } from '../concat';
import { touching } from '../touching';

// What an image is sent as: the parts of the file that stay, and a few new bytes between them.

export type Piece = { readonly kind: 'copy'; readonly start: number; readonly end: number } | { readonly kind: 'bytes'; readonly bytes: Uint8Array };

/** Asks for bytes and yields the pieces to send, in order; returns whether the whole image was understood. */
export type PieceScan = Generator<Need | Piece, boolean, Uint8Array>;

type Kept = { readonly start: number; readonly end: number; readonly before: Uint8Array };

export type Layout = {
  /** In order, apart from each other, none empty. */
  readonly kept: readonly Kept[];
  readonly tail: Uint8Array;
  readonly length: number;
};

/** An image that keeps more separate parts than this is not a photo or a drawing a person made. */
export const MAX_PARTS = 4096;

const NONE: Uint8Array = new Uint8Array(0);

export const copy = (start: number, end: number): Piece => ({ kind: 'copy', start, end });

export const bytes = (added: Uint8Array): Piece => ({ kind: 'bytes', bytes: added });

/** Puts the pieces together in one pass; refuses more than MAX_PARTS kept or new ones. */
const createLayout = () => {
  const kept = new Set<Kept>();
  let tail = NONE;
  let length = 0;
  let added = 0;

  const add = (piece: Piece): boolean => {
    switch (piece.kind) {
      case 'copy': {
        const { start, end } = piece;
        if (start === end) return true;
        kept.add({ start, end, before: tail });
        tail = NONE;
        length = length + end - start;
        return kept.size <= MAX_PARTS;
      }
      case 'bytes':
        if (piece.bytes.length === 0) return true;
        tail = concat([tail, piece.bytes]);
        length = length + piece.bytes.length;
        added = added + 1;
        return added <= MAX_PARTS;
      default: {
        const _exhaustive: never = piece;
        return _exhaustive;
      }
    }
  };

  const layout = (): Layout => ({ kept: [...kept], tail, length });

  return { add, layout };
};

/** The scan with the pieces that lie side by side in the file joined, so that a long image is a few parts. */
const joining = function* (scan: PieceScan): PieceScan {
  let open: Extract<Piece, { kind: 'copy' }> | undefined;
  let step = scan.next(NONE);
  while (step.done !== true) {
    const asked = step.value;
    if (!('kind' in asked)) {
      step = scan.next(yield asked);
      continue;
    }
    if (asked.kind === 'copy' && open?.end === asked.start) {
      open = { ...open, end: asked.end };
    } else {
      if (open !== undefined) yield open;
      open = asked.kind === 'copy' ? asked : undefined;
      if (asked.kind === 'bytes') yield asked;
    }
    step = scan.next(NONE);
  }
  if (open !== undefined) yield open;
  return step.value;
};

export const layoutOf = function* (scan: PieceScan): Scan<Layout | undefined> {
  const pieces = joining(scan);
  const { add, layout } = createLayout();
  let step = pieces.next(NONE);
  while (step.done !== true) {
    if (!('kind' in step.value)) {
      step = pieces.next(yield step.value);
      continue;
    }
    if (!add(step.value)) return undefined;
    step = pieces.next(NONE);
  }
  return step.value ? layout() : undefined;
};

export const piecesIn = function* ({ kept, tail }: Layout): Generator<Piece, void> {
  for (const { start, end, before } of kept) {
    // An empty piece would keep the parts around it from joining.
    if (before.length > 0) yield bytes(before);
    yield copy(start, end);
  }
  yield bytes(tail);
};

type LayoutSpan = { readonly start: number; readonly end: number; readonly plain: boolean };

/**
 * The stretches of the file to read for the layout. A plain one is sent as it is, so the runtime can pipe it; the others
 * go through `cut`. The first and the last byte of a long part stay with `cut`, which puts the new bytes next to them.
 */
export const spansOfLayout = ({ kept }: Layout): readonly LayoutSpan[] => {
  const plain = kept.map(({ start, end }) => ({ start: start + 1, end: end - 1, plain: true })).filter(({ start, end }) => end - start >= PLAIN_BYTES);
  const from = kept[0]?.start ?? 0;
  const to = kept.at(-1)?.end ?? 0;
  const cutBefore = plain.flatMap((span, index) => [{ start: plain[index - 1]?.end ?? from, end: span.start, plain: false }, span]);
  return [...cutBefore, { start: plain.at(-1)?.end ?? from, end: to, plain: false }];
};

/** What of the layout comes from `chunk`, which stands at `at` in the file. */
export const cut = (chunk: Uint8Array, at: number, { kept, tail }: Layout): Uint8Array => {
  const to = at + chunk.length;
  const last = kept.at(-1);
  return concat(
    touching(kept, at, to).flatMap((part) => {
      const { start, end, before } = part;
      const stays = chunk.subarray(Math.max(start - at, 0), end - at);
      return [...(start >= at ? [before] : []), stays, ...(part === last && end <= to ? [tail] : [])];
    }),
  );
};
