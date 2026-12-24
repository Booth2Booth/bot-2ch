import type { Scan } from '../byte-scan';
import { bytes, copy, layoutOf, piecesIn } from './layout';
import type { Layout, PieceScan } from './layout';
import { textAt, viewOf } from './read-bytes';

const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
const EXTENDED_BYTES = 10;
/** VP8X flags that announce an EXIF and an XMP chunk. */
const METADATA_FLAGS = 0x0c;

const FRAME_HEADER_BYTES = 16;

const KEPT: ReadonlySet<string> = new Set(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ICCP']);
/** A frame may hold unknown chunks of its own after its pixels. */
const KEPT_IN_FRAME: ReadonlySet<string> = new Set(['VP8 ', 'VP8L', 'ALPH']);

type Chunk = { readonly type: string; readonly at: number; readonly body: number; readonly end: number; readonly next: number };

const chunkAt = function* (at: number, limit: number): Scan<Chunk | undefined> {
  const body = at + CHUNK_HEADER_BYTES;
  if (body > limit) return undefined;
  const head = yield { at, length: CHUNK_HEADER_BYTES };
  const type = textAt(head, 0, 4);
  const length = viewOf(head).getUint32(4, true);
  const end = body + length;
  if (end > limit || (type === 'VP8X' && length !== EXTENDED_BYTES)) return undefined;
  // Chunks are padded to an even length; some writers leave out the last pad.
  return { type, at, body, end, next: Math.min(end + (length % 2), limit) };
};

const framePieces = function* (from: number, to: number): PieceScan {
  if (from + FRAME_HEADER_BYTES > to) return false;
  yield copy(from, from + FRAME_HEADER_BYTES);
  let at = from + FRAME_HEADER_BYTES;
  while (at < to) {
    const chunk = yield* chunkAt(at, to);
    if (chunk === undefined) return false;
    if (KEPT_IN_FRAME.has(chunk.type)) yield copy(at, chunk.next);
    at = chunk.next;
  }
  return true;
};

const le32 = (value: number): Uint8Array => {
  const written = new Uint8Array(4);
  viewOf(written).setUint32(0, value, true);
  return written;
};

/** An ANMF chunk with what its frame keeps, and the size of that. A frame that keeps everything stays in one part. */
const animationPieces = function* ({ at, body, end, next }: Chunk): PieceScan {
  const frame = yield* layoutOf(framePieces(body, end));
  if (frame === undefined) return false;
  if (frame.length === end - body && next - end === frame.length % 2) {
    yield copy(at, next);
    return true;
  }
  yield copy(at, at + 4);
  yield bytes(le32(frame.length));
  yield* piecesIn(frame);
  yield bytes(new Uint8Array(frame.length % 2));
  return true;
};

/** The VP8X chunk without the metadata flags, which are its first byte. */
const extendedPieces = function* ({ at, body, next }: Chunk): PieceScan {
  const flags = (yield { at: body, length: 1 })[0] ?? 0;
  yield copy(at, body);
  yield bytes(Uint8Array.of(flags & ~METADATA_FLAGS));
  yield copy(body + 1, next);
  return true;
};

const chunkPieces = function* (chunk: Chunk): PieceScan {
  switch (chunk.type) {
    case 'VP8X':
      return yield* extendedPieces(chunk);
    case 'ANMF':
      return yield* animationPieces(chunk);
    default:
      if (KEPT.has(chunk.type)) yield copy(chunk.at, chunk.next);
      return true;
  }
};

const chunksPieces = function* (to: number): PieceScan {
  let at = HEADER_BYTES;
  while (at < to) {
    const chunk = yield* chunkAt(at, to);
    if (chunk === undefined) return false;
    const understood = yield* chunkPieces(chunk);
    if (!understood) return false;
    at = chunk.next;
  }
  return true;
};

const piecesOf = function* (size: number): PieceScan {
  if (size < HEADER_BYTES) return false;
  const riffEnd = CHUNK_HEADER_BYTES + viewOf(yield { at: 0, length: HEADER_BYTES }).getUint32(4, true);
  if (riffEnd > size) return false;
  const chunks = yield* layoutOf(chunksPieces(riffEnd));
  if (chunks === undefined) return false;
  yield copy(0, 4);
  yield bytes(le32(HEADER_BYTES - CHUNK_HEADER_BYTES + chunks.length));
  yield copy(CHUNK_HEADER_BYTES, HEADER_BYTES);
  yield* piecesIn(chunks);
  return true;
};

export const webpLayout = (size: number): Scan<Layout | undefined> => layoutOf(piecesOf(size));
