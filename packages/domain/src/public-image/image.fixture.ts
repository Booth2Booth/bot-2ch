// Images built byte by byte for the public-image tests. Every place that can carry text about the photo gets MARK.

export const MARK = 'SENTINEL';

const encoder = new TextEncoder();

export const ascii = (text: string): Uint8Array => encoder.encode(text);

export const join = (...parts: readonly (Uint8Array | readonly number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => Array.from(part)));

export const be16 = (value: number): readonly number[] => [(value >> 8) & 0xff, value & 0xff];

export const be32 = (value: number): readonly number[] => [...be16(value >>> 16), ...be16(value & 0xffff)];

const le32 = (value: number): readonly number[] => be32(value).toReversed();

export const latin1 = (bytes: Uint8Array): string => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

// --- JPEG ---

export const SOI = [0xff, 0xd8];
export const EOI = [0xff, 0xd9];

export const segment = (marker: number, payload: Uint8Array | readonly number[]): Uint8Array => join([0xff, marker], be16(payload.length + 2), payload);

export const JFIF = segment(0xe0, join(ascii('JFIF\0'), [1, 1, 0, 0, 72, 0, 72, 0, 0]));
export const ICC = segment(0xe2, join(ascii('ICC_PROFILE\0'), [1, 1, 9, 9]));
export const ADOBE = segment(0xee, join(ascii('Adobe'), [0, 100, 0, 0, 0, 0, 1]));
export const DQT = segment(0xdb, [0, 1, 2, 3]);
export const SOF = segment(0xc0, [8, 0, 2, 0, 3, 1, 1, 0x11, 0]);
export const DHT = segment(0xc4, [0, 7, 7]);
export const DRI = segment(0xdd, [0, 4]);
export const SOS = segment(0xda, [1, 1, 0, 0, 63, 0]);
/** Entropy-coded data with a stuffed 0xFF, a restart marker and fill bytes. */
export const SCAN = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xd7, 0x78];

type ByteOrder = 'II' | 'MM';

type Entry = { readonly tag: number; readonly value: number };

/** A TIFF block with one IFD of SHORT entries, then `tail` (where the photo's text and thumbnail sit). */
export const tiff = (order: ByteOrder, entries: readonly Entry[], tail: Uint8Array = ascii(MARK)): Uint8Array => {
  const u16 = (value: number) => (order === 'MM' ? be16(value) : be16(value).toReversed());
  const u32 = (value: number) => (order === 'MM' ? be32(value) : le32(value));
  return join(ascii(order), u16(42), u32(8), u16(entries.length), ...entries.map(({ tag, value }) => join(u16(tag), u16(3), u32(1), u16(value), [0, 0])), u32(0), tail);
};

export const exifSegment = (block: Uint8Array): Uint8Array => segment(0xe1, join(ascii('Exif\0\0'), block));

// --- PNG ---

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The CRC is never read, so any four bytes do. */
export const pngChunk = (type: string, data: Uint8Array | readonly number[]): Uint8Array => join(be32(data.length), ascii(type), data, [1, 2, 3, 4]);

// --- WebP ---

export const riffChunk = (type: string, data: Uint8Array | readonly number[]): Uint8Array => join(ascii(type), le32(data.length), data, data.length % 2 === 1 ? [0] : []);

export const webp = (...chunks: readonly Uint8Array[]): Uint8Array => {
  const body = join(ascii('WEBP'), ...chunks);
  return join(ascii('RIFF'), le32(body.length), body);
};

// --- GIF ---

export const subBlocks = (data: Uint8Array | readonly number[]): Uint8Array => join([data.length], data, [0]);
