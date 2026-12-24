import { assemble } from './assemble';
import type { Pieces } from './assemble';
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

/** The VP8X chunk without the metadata flags. */
const withoutFlags = (chunk: Uint8Array): Uint8Array => chunk.map((byte, index) => (index === CHUNK_HEADER_BYTES ? byte & ~METADATA_FLAGS : byte));

type Chunk = { readonly type: string; readonly end: number; readonly next: number };

const chunkAt = (bytes: Uint8Array, at: number, limit: number): Chunk | undefined => {
  if (at + CHUNK_HEADER_BYTES > limit) return undefined;
  const type = textAt(bytes, at, 4);
  const length = viewOf(bytes).getUint32(at + 4, true);
  const end = at + CHUNK_HEADER_BYTES + length;
  if (end > limit || (type === 'VP8X' && length !== EXTENDED_BYTES)) return undefined;
  // Chunks are padded to an even length; some writers leave out the last pad.
  return { type, end, next: Math.min(end + (length % 2), limit) };
};

const framePieces = function* (frame: Uint8Array): Pieces {
  if (frame.length < FRAME_HEADER_BYTES) return false;
  yield frame.subarray(0, FRAME_HEADER_BYTES);
  let at = FRAME_HEADER_BYTES;
  while (at < frame.length) {
    const chunk = chunkAt(frame, at, frame.length);
    if (chunk === undefined) return false;
    if (KEPT_IN_FRAME.has(chunk.type)) yield frame.subarray(at, chunk.next);
    at = chunk.next;
  }
  return true;
};

/** The ANMF chunk around a rebuilt frame. */
const frameChunk = (frame: Uint8Array): Uint8Array => {
  const chunk = new Uint8Array(CHUNK_HEADER_BYTES + frame.length + (frame.length % 2));
  chunk.set([0x41, 0x4e, 0x4d, 0x46]);
  viewOf(chunk).setUint32(4, frame.length, true);
  chunk.set(frame, CHUNK_HEADER_BYTES);
  return chunk;
};

/** What to keep of one chunk: nothing for metadata, undefined when it cannot be read. */
const keptOf = (bytes: Uint8Array, at: number, { type, end, next }: Chunk): Uint8Array | undefined => {
  switch (type) {
    case 'VP8X':
      return withoutFlags(bytes.subarray(at, next));
    case 'ANMF': {
      const frame = assemble(framePieces, bytes.subarray(at + CHUNK_HEADER_BYTES, end));
      return frame === undefined ? undefined : frameChunk(frame);
    }
    default:
      return KEPT.has(type) ? bytes.subarray(at, next) : new Uint8Array(0);
  }
};

const piecesOf = function* (bytes: Uint8Array): Pieces {
  if (bytes.length < HEADER_BYTES) return false;
  const riffEnd = CHUNK_HEADER_BYTES + viewOf(bytes).getUint32(4, true);
  if (riffEnd > bytes.length) return false;
  yield bytes.subarray(0, HEADER_BYTES);
  let at = HEADER_BYTES;
  while (at < riffEnd) {
    const chunk = chunkAt(bytes, at, riffEnd);
    if (chunk === undefined) return false;
    const kept = keptOf(bytes, at, chunk);
    if (kept === undefined) return false;
    yield kept;
    at = chunk.next;
  }
  return true;
};

export const publicWebP = (bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => {
  const cleaned = assemble(piecesOf, bytes);
  if (cleaned === undefined) return undefined;
  viewOf(cleaned).setUint32(4, cleaned.length - CHUNK_HEADER_BYTES, true);
  return cleaned;
};
