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

/** Marker and length, `Exif`, a big-endian TIFF header, one entry (the tag, SHORT, one value) up to its value. */
const BEFORE_VALUE = '\xff\xe1\x00\x22Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00';
/** The entry's padding and no next directory. */
const AFTER_VALUE = '\x00\x00\x00\x00\x00\x00';

/** A JPEG APP1 segment whose EXIF holds the orientation and nothing else. */
export const orientationSegment = (orientation: number): Uint8Array => Uint8Array.from(`${BEFORE_VALUE}${String.fromCharCode(orientation)}${AFTER_VALUE}`, (char) => char.charCodeAt(0));
