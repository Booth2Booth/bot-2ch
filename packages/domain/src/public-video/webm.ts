import { zeros } from '../byte-patch';
import type { Patch } from '../byte-patch';
import { limited } from '../byte-scan';
import type { Scan } from '../byte-scan';
import { collectPatches } from '../patch-scan';
import type { PatchScan } from '../patch-scan';

// A WebM (EBML) with only what it takes to play it: the elements that stay are listed by ID, and every other one
// becomes a Void element of the same size. A phone video converted by ffmpeg carries its location in Tags.

/** A live recording is walked block by block: hours of them, and still a second or so of work. */
export const MAX_ASKED = 2 ** 20;

/** A recording has a handful of things to blank, and a tag or two for each track. */
export const MAX_PATCHES = 65_536;

/** `end` is undefined for an element of unknown size. */
type Element = { readonly id: number; readonly start: number; readonly body: number; readonly end: number | undefined };

type Sized = Element & { readonly end: number };

const ID = {
  EBML: 0x1a45dfa3,
  SEGMENT: 0x18538067,
  SEEK_HEAD: 0x114d9b74,
  INFO: 0x1549a966,
  TRACKS: 0x1654ae6b,
  CLUSTER: 0x1f43b675,
  CUES: 0x1c53bb6b,
  ATTACHMENTS: 0x1941a469,
  CHAPTERS: 0x1043a770,
  TAGS: 0x1254c367,
  TRACK_ENTRY: 0xae,
  TRACK_TYPE: 0x83,
  TIMESTAMP_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  MUXING_APP: 0x4d80,
  WRITING_APP: 0x5741,
} as const;

/** What ends a cluster of unknown size. */
const ABOVE_CLUSTER: ReadonlySet<number> = new Set([ID.EBML, ID.SEGMENT, ID.SEEK_HEAD, ID.INFO, ID.TRACKS, ID.CLUSTER, ID.CUES, ID.ATTACHMENTS, ID.CHAPTERS, ID.TAGS]);

/**
 * Number, UID, enabled, default, forced and lacing flags, default duration, language, codec and its setup, delay,
 * pre-roll, block additions, encodings, and the picture or sound layout. Not the names of the track and the codec.
 */
const TRACK_FIELDS: ReadonlySet<number> = new Set([0xd7, 0x73c5, 0xb9, 0x88, 0x55aa, 0x9c, 0x23e383, 0x22b59c, 0x22b59d, 0x86, 0x63a2, 0x56aa, 0x56bb, 0x55ee, 0x41e4, 0x6d80, 0xe0, 0xe1]);

const HEADER_BYTES = 12;

/** The number of bytes a first byte announces: one more than its leading zeros. */
const lengthOf = (first: number): number => Math.clz32(first) - 23;

const numberOf = (bytes: Uint8Array): number => bytes.reduce((value, byte) => value * 256 + byte, 0);

const elementAt = function* (at: number, limit: number): Scan<Element | undefined> {
  const header = yield { at, length: HEADER_BYTES };
  const idBytes = lengthOf(header[0] ?? 0);
  const first = header[idBytes] ?? 0;
  const sizeBytes = lengthOf(first);
  const body = idBytes + sizeBytes;
  if (idBytes > 4 || sizeBytes > 8 || at + body > limit) return undefined;
  const id = numberOf(header.subarray(0, idBytes));
  // The size without the bit that announced its length; all ones means unknown.
  const size = numberOf(Uint8Array.from([first & (0xff >> sizeBytes), ...header.subarray(idBytes + 1, body)]));
  if (size === 2 ** (7 * sizeBytes) - 1) return { id, start: at, body: at + body, end: undefined };
  const end = at + body + size;
  return end > limit ? undefined : { id, start: at, body: at + body, end };
};

/** A cluster of unknown size ends where an element of a higher level starts. */
const clusterEnd = function* (from: number, limit: number): Scan<number | undefined> {
  let at = from;
  while (at < limit) {
    const element = yield* elementAt(at, limit);
    if (element === undefined) return undefined;
    if (ABOVE_CLUSTER.has(element.id)) return at;
    if (element.end === undefined) return undefined;
    at = element.end;
  }
  return limit;
};

/** The element with its end found, when it has none of its own. */
const sized = function* (element: Element | undefined, limit: number): Scan<Sized | undefined> {
  if (element === undefined) return undefined;
  if (element.end !== undefined) return { ...element, end: element.end };
  switch (element.id) {
    case ID.SEGMENT:
      return { ...element, end: limit };
    case ID.CLUSTER: {
      const end = yield* clusterEnd(element.body, limit);
      return end === undefined ? undefined : { ...element, end };
    }
    default:
      return undefined;
  }
};

const VOID = 0xec;
/** The longest element a Void with a one-byte size replaces. */
const SHORT_VOID_BYTES = 128;

const voided = ({ start, end }: Sized): Patch => {
  const length = end - start;
  if (length <= SHORT_VOID_BYTES) return { start, end, lead: Uint8Array.from([VOID, 0x80 | (length - 2)]) };
  const lead = new Uint8Array(9);
  const view = new DataView(lead.buffer);
  const size = length - lead.length;
  view.setUint32(1, Math.floor(size / 2 ** 32));
  view.setUint32(5, size % 2 ** 32);
  lead.set([VOID, 0x01]);
  return { start, end, lead };
};

type Visit = (element: Sized) => PatchScan;

/** The elements of [from, to), each by its rule. */
const walk = function* (visit: Visit, from: number, to: number): PatchScan {
  let at = from;
  while (at < to) {
    const element: Sized | undefined = yield* sized(yield* elementAt(at, to), to);
    if (element === undefined) return false;
    const understood = yield* visit(element);
    if (!understood) return false;
    at = element.end;
  }
  return true;
};

const infoField: Visit = function* (field) {
  switch (field.id) {
    case ID.TIMESTAMP_SCALE:
    case ID.DURATION:
      return true;
    case ID.MUXING_APP:
    case ID.WRITING_APP:
      // Both must be there, so only their text goes.
      yield zeros(field.body, field.end);
      return true;
    default:
      yield voided(field);
      return true;
  }
};

const PICTURE = 1;
const SOUND = 2;

/** Picture and sound play. The text of any other track lies in the clusters, which nothing here looks into. */
const trackField: Visit = function* (field) {
  // Nobody would see a track inside a track, nor ask for its type.
  if (field.id === ID.TRACK_ENTRY) return false;
  if (field.id !== ID.TRACK_TYPE) {
    if (!TRACK_FIELDS.has(field.id)) yield voided(field);
    return true;
  }
  const length = field.end - field.body;
  const type = numberOf((yield { at: field.body, length: 8 }).subarray(0, Math.min(length, 8)));
  return type === PICTURE || type === SOUND;
};

const trackEntry: Visit = function* (entry) {
  if (entry.id === ID.TRACK_ENTRY) return yield* walk(trackField, entry.body, entry.end);
  yield voided(entry);
  return true;
};

const segmentPart: Visit = function* (part) {
  switch (part.id) {
    case ID.SEEK_HEAD:
    case ID.CLUSTER:
    case ID.CUES:
      return true;
    case ID.INFO:
      return yield* walk(infoField, part.body, part.end);
    case ID.TRACKS:
      return yield* walk(trackEntry, part.body, part.end);
    case ID.EBML:
    case ID.SEGMENT:
      return false;
    default:
      yield voided(part);
      return true;
  }
};

const scanFile = function* (size: number): PatchScan {
  let headers = 0;
  let segments = 0;
  let tracks = 0;
  const understood = yield* walk(
    function* (part) {
      switch (part.id) {
        case ID.EBML:
          headers = headers + 1;
          return true;
        case ID.SEGMENT:
          segments = segments + 1;
          return yield* walk(
            function* (child) {
              tracks = tracks + (child.id === ID.TRACKS ? 1 : 0);
              return yield* segmentPart(child);
            },
            part.body,
            part.end,
          );
        default:
          yield voided(part);
          return true;
      }
    },
    0,
    size,
  );
  return understood && headers === 1 && segments === 1 && tracks > 0;
};

/** What to overwrite so that the file only plays; undefined when it cannot be read to its end within the bounds. */
export const webmPatches = (size: number): Scan<readonly Patch[] | undefined> => limited(collectPatches(scanFile(size), size, MAX_PATCHES), MAX_ASKED);
