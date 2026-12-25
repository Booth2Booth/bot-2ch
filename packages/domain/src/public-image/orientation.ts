import { textAt, viewOf } from './read-bytes';

const ORIENTATION_TAG = 0x0112;
const ENTRY_BYTES = 12;

const isLittleEndian = (tiff: Uint8Array): boolean | undefined => {
  switch (textAt(tiff, 0, 2)) {
    case 'II':
      return true;
    case 'MM':
      return false;
    default:
      return undefined;
  }
};

/** The orientation (2 to 8) in the first IFD of a TIFF block; undefined when upright, absent or malformed. */
export const orientationOf = (tiff: Uint8Array): number | undefined => {
  const little = isLittleEndian(tiff);
  if (little === undefined || tiff.length < 8) return undefined;
  const view = viewOf(tiff);
  const ifd = view.getUint32(4, little);
  if (ifd + 2 > tiff.length) return undefined;
  const end = ifd + 2 + view.getUint16(ifd, little) * ENTRY_BYTES;
  for (let entry = ifd + 2; entry < end && entry + ENTRY_BYTES <= tiff.length; entry = entry + ENTRY_BYTES) {
    if (view.getUint16(entry, little) !== ORIENTATION_TAG) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 2 && value <= 8 ? value : undefined;
  }
  return undefined;
};

const EXIF = 'Exif\0\0';

/** The TIFF block of a JPEG APP1 payload. Browsers turn a photo by the first one that is not empty, whatever it says. */
export const exifIn = (payload: Uint8Array): Uint8Array | undefined => (textAt(payload, 0, EXIF.length) === EXIF && payload.length > EXIF.length ? payload.subarray(EXIF.length) : undefined);

const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0));

/** A big-endian TIFF block with one entry (the tag, SHORT, one value) and no next directory. */
const orientationBlock = (orientation: number): string => `MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00${String.fromCharCode(orientation)}\x00\x00\x00\x00\x00\x00`;

/** A JPEG APP1 segment whose EXIF holds the orientation and nothing else. */
export const orientationSegment = (orientation: number): Uint8Array => latin1(`\xff\xe1\x00\x22${EXIF}${orientationBlock(orientation)}`);

const crcOfByte = (byte: number): number => Array.from({ length: 8 }).reduce<number>((crc) => (crc >>> 1) ^ (crc % 2 === 0 ? 0 : 0xedb88320), byte);

/** The checksum of a PNG chunk, over its type and data. */
const crc32 = (bytes: Uint8Array): number => ~bytes.reduce((crc, byte) => (crc >>> 8) ^ crcOfByte((crc ^ byte) & 0xff), -1);

/** A PNG eXIf chunk that holds the orientation and nothing else. */
export const orientationChunk = (orientation: number): Uint8Array => {
  const chunk = latin1(`\x00\x00\x00\x1aeXIf${orientationBlock(orientation)}\x00\x00\x00\x00`);
  viewOf(chunk).setInt32(chunk.length - 4, crc32(chunk.subarray(4, -4)));
  return chunk;
};
