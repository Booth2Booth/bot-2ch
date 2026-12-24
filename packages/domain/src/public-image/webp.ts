import { assemble } from './assemble';
import type { Pieces } from './assemble';
import { textAt, viewOf } from './read-bytes';

const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
const EXTENDED_BYTES = 10;
/** VP8X flags that announce an EXIF and an XMP chunk. */
const METADATA_FLAGS = 0x0c;

const KEPT: ReadonlySet<string> = new Set(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

/** The VP8X chunk without the metadata flags. */
const withoutFlags = (chunk: Uint8Array): Uint8Array => chunk.map((byte, index) => (index === CHUNK_HEADER_BYTES ? byte & ~METADATA_FLAGS : byte));

type Chunk = { type: string; next: number };

const chunkAt = (bytes: Uint8Array, at: number, riffEnd: number): Chunk | undefined => {
  if (at + CHUNK_HEADER_BYTES > riffEnd) return undefined;
  const type = textAt(bytes, at, 4);
  const length = viewOf(bytes).getUint32(at + 4, true);
  const end = at + CHUNK_HEADER_BYTES + length;
  if (end > riffEnd || (type === 'VP8X' && length !== EXTENDED_BYTES)) return undefined;
  // Chunks are padded to an even length; some writers leave out the last pad.
  return { type, next: Math.min(end + (length % 2), riffEnd) };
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
    if (chunk.type === 'VP8X') yield withoutFlags(bytes.subarray(at, chunk.next));
    if (KEPT.has(chunk.type)) yield bytes.subarray(at, chunk.next);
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
