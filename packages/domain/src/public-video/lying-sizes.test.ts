import { describe, expect, it } from 'vitest';
import { overwritten, spansOf } from '../byte-patch';
import type { Patch } from '../byte-patch';
import type { Scan } from '../byte-scan';
import { ascii, be32, join, latin1 } from '../public-image/image.fixture';
import { MAX_ASKED as MAX_BOXES, mp4Patches } from './mp4';
import { box, dataTrack, element, fragmented, FTYP, movie, mvhd, recording, sampleTables, videoTrack, webmTrack } from './video.fixture';
import { MAX_ASKED as MAX_ELEMENTS, webmPatches } from './webm';

// Files that end too early, or in which one size is not true. Such a file is withheld, or it is served by the structure
// it claims: what a lying box claims for itself counts as its own.

const DIRTY = { clean: false };

type Format = { readonly patchesOf: (size: number) => Scan<readonly Patch[] | undefined>; readonly maxAsked: number };

const MP4: Format = { patchesOf: mp4Patches, maxAsked: MAX_BOXES };
const WEBM: Format = { patchesOf: webmPatches, maxAsked: MAX_ELEMENTS };

/** Runs the scan and checks that it stays in the file and within its bound. */
const boundedPatches = ({ patchesOf, maxAsked }: Format, file: Uint8Array): readonly Patch[] | undefined => {
  const scan = patchesOf(file.length);
  let asked = 0;
  let step = scan.next(new Uint8Array(0));
  while (step.done !== true) {
    const { at, length } = step.value;
    asked = asked + 1;
    if (asked > maxAsked || at < 0 || at > file.length || !Number.isSafeInteger(at + length)) throw new Error(`question ${asked} asks for ${length} bytes at ${at}`);
    step = scan.next(file.subarray(at, at + length));
  }
  return step.value;
};

/** The served file, or undefined; every range of it is checked to be a slice of the whole. */
const served = (format: Format, file: Uint8Array): Uint8Array | undefined => {
  const patches = boundedPatches(format, file);
  if (patches === undefined) return undefined;
  const whole = overwritten(file, 0, patches);
  const step = Math.ceil(file.length / 7);
  for (let offset = 0; offset < file.length; offset = offset + step) {
    const length = Math.min(step + 5, file.length - offset);
    const read = join(...spansOf(patches, { offset, length }).map((span) => overwritten(file.subarray(span.start, span.end), span.start, span.patches)));
    expect(latin1(read)).toBe(latin1(whole.subarray(offset, offset + length)));
  }
  return whole;
};

/** A shifted size can leave a few letters in a short field that stays, such as the type of a handler; never a whole mark. */
const marksIn = (file: Uint8Array): readonly number[] => Array.from(latin1(file).matchAll(/SENTINEL/g), ({ index }) => index);

type Lie = { readonly name: string; readonly file: Uint8Array; readonly start: number; readonly end: number };

/** Serves a file with a lie in it; a mark may be left only in what the lying box claims. Says whether it was served. */
const isServed = (format: Format, { name, file, start, end }: Lie): boolean => {
  const whole = served(format, file);
  if (whole === undefined) return false;
  expect([name, marksIn(whole).filter((at) => at < start || at >= end)]).toEqual([name, []]);
  expect([name, latin1(served(format, whole) ?? ascii('withheld')) === latin1(whole)]).toEqual([name, true]);
  return true;
};

const written = (file: Uint8Array, at: number, bytes: Uint8Array | readonly number[]): Uint8Array => join(file.subarray(0, at), bytes, file.subarray(at + bytes.length));

const prefixes = (file: Uint8Array): readonly Uint8Array[] => Array.from({ length: file.length }, (_, length) => file.subarray(0, length));

// --- MP4 ---

const BOX =
  /moov|mvhd|trak|tkhd|edts|elst|mdia|mdhd|hdlr|minf|vmhd|smhd|dinf|dref|url |stbl|stsd|avc1|avcC|pasp|mp4a|esds|stts|stsc|stsz|stco|co64|mvex|mehd|trex|moof|mfhd|traf|tfhd|tfdt|trun|mfra|tfra|mfro|sidx|styp|ftyp|mdat|udta|meta|uuid|free|skip|priv|tref|emsg|prft/g;

const sizeAt = (file: Uint8Array, at: number): number => new DataView(file.buffer, file.byteOffset + at).getUint32(0);

const boxLies = (file: Uint8Array): readonly Lie[] =>
  Array.from(latin1(file).matchAll(BOX), ({ 0: type, index }) => ({ type, start: index - 4 }))
    .filter(({ start }) => sizeAt(file, start) >= 8 && start + sizeAt(file, start) <= file.length)
    .flatMap(({ type, start }) => {
      const size = sizeAt(file, start);
      const next = start + size < file.length - 4 ? sizeAt(file, start + size) : 0;
      const sizes = [0, 2, 7, 8, size - 1, size + 1, size + 8, size + next, file.length - start, file.length - start + 1, 0x7fff_ffff, 0xffff_ffff];
      const plain = sizes.map((lie) => ({ name: `${type} at ${start}: ${size} -> ${lie}`, file: written(file, start, be32(lie)), start, end: lie === 0 ? file.length : start + lie }));
      const large = [
        [0, 0],
        [0, 15],
        [0, 16],
        [0, size],
        [1, 0],
        [0xffff_ffff, 0xffff_ffff],
      ].map(([high = 0, low = 0]) => ({
        name: `${type} at ${start}: ${size} -> 64-bit ${high}:${low}`,
        file: written(written(file, start, be32(1)), start + 8, join(be32(high), be32(low))),
        start,
        end: start + high * 2 ** 32 + low,
      }));
      return [...plain, ...large];
    });

describe('an MP4 that lies', () => {
  const FILES = [
    ['a movie with its index first', movie({ moov: 'front' }, DIRTY)],
    ['a movie with its index last', movie({ moov: 'end' }, DIRTY)],
    ['a movie in fragments', fragmented(DIRTY)],
  ] as const;

  it.each(FILES)('gives nothing away when %s is cut anywhere', (_name, file) => {
    for (const cut of prefixes(file)) expect([cut.length, marksIn(served(MP4, cut) ?? cut.subarray(0, 0))]).toEqual([cut.length, []]);
  });

  it.each(FILES)('gives nothing away when one size in %s is not true', (_name, file) => {
    const lies = boxLies(file);
    const answers = lies.map((lie) => isServed(MP4, lie));

    expect(lies.length).toBeGreaterThan(500);
    expect(answers).toContain(true);
    expect(answers).toContain(false);
  });
});

describe('an MP4 whose track hides another one', () => {
  const picture = videoTrack({ offsets: [] }, 0, DIRTY);
  const hiddenAt = (at: number) => dataTrack('meta', [sampleTables.stsc([1, 1]), sampleTables.sizes(8), sampleTables.stco({ offsets: [at] })]);

  it.each([
    ['a picture track', (hidden: Uint8Array) => [box('trak', picture.subarray(8), hidden)]],
    ['a data track', (hidden: Uint8Array) => [picture, box('trak', hidden.subarray(8), hidden)]],
  ])('loses the hidden one and its samples in %s', (_name, tracks) => {
    const build = (at: number) => join(FTYP, box('moov', mvhd(0, DIRTY), ...tracks(hiddenAt(at))));
    const file = join(build(build(0).length + 8), box('mdat', ascii('SENTINEL')));

    expect(marksIn(served(MP4, file) ?? file)).toEqual([]);
  });
});

// --- WebM ---

const PARENTS: ReadonlySet<string> = new Set(['18538067', '1549a966', '1654ae6b', 'ae', 'e0', '1f43b675', '1254c367', '7373', '67c8']);

type Place = { readonly id: string; readonly start: number; readonly sizeAt: number; readonly sizeBytes: number; readonly end: number };

/** Every element of a well-formed file. */
const placesIn = (file: Uint8Array, from: number, to: number): readonly Place[] => {
  let places: readonly Place[] = [];
  let at = from;
  while (at < to) {
    const sizeStart = at + 1 + Math.clz32(file[at] ?? 0) - 24;
    const sizeBytes = 1 + Math.clz32(file[sizeStart] ?? 0) - 24;
    const body = sizeStart + sizeBytes;
    const digits = Array.from(file.subarray(sizeStart, body), (byte, index) => (index === 0 ? byte & (0xff >> sizeBytes) : byte));
    const size = digits.reduce((value, byte) => value * 256 + byte, 0);
    const end = size >= 2 ** (7 * sizeBytes) - 1 ? to : body + size;
    const id = Buffer.from(file.subarray(at, sizeStart)).toString('hex');
    places = [...places, { id, start: at, sizeAt: sizeStart, sizeBytes, end }, ...(PARENTS.has(id) ? placesIn(file, body, end) : [])];
    at = end;
  }
  return places;
};

const sizeOf = (size: number, sizeBytes: number): readonly number[] =>
  Array.from({ length: sizeBytes }, (_, index) => (Math.floor(size / 256 ** (sizeBytes - 1 - index)) % 256) | (index === 0 ? 0x80 >> (sizeBytes - 1) : 0));

const elementLies = (file: Uint8Array): readonly Lie[] =>
  placesIn(file, 0, file.length).flatMap(({ id, start, sizeAt: at, sizeBytes, end }, index, places) => {
    const body = at + sizeBytes;
    const size = end - body;
    const next = places.slice(index + 1).find((place) => place.start === end)?.end ?? end;
    const unknown = 2 ** (7 * sizeBytes) - 1;
    return [0, size - 1, size + 1, next - body, file.length - body, file.length - body + 1, unknown - 1, unknown]
      .filter((lie) => lie >= 0 && lie <= unknown)
      .map((lie) => ({ name: `${id} at ${start}: ${size} -> ${lie}`, file: written(file, at, sizeOf(lie, sizeBytes)), start, end: lie === unknown ? file.length : body + lie }));
  });

describe('a WebM that lies', () => {
  const FILES = [
    ['a recording', recording({ live: false, tags: 'end' }, DIRTY)],
    ['a live recording', recording({ live: true, tags: 'front' }, DIRTY)],
  ] as const;

  it.each(FILES)('gives nothing away when %s is cut anywhere', (_name, file) => {
    for (const cut of prefixes(file)) expect([cut.length, marksIn(served(WEBM, cut) ?? cut.subarray(0, 0))]).toEqual([cut.length, []]);
  });

  it.each(FILES)('gives nothing away when one size in %s is not true', (_name, file) => {
    const lies = elementLies(file);
    const answers = lies.map((lie) => isServed(WEBM, lie));

    expect(lies.length).toBeGreaterThan(200);
    expect(answers).toContain(true);
    expect(answers).toContain(false);
  });

  it('withholds a track that hides another one: the text of a hidden track lies in the clusters', () => {
    const hiding = join(element('d7', [1], 1), element('83', [1], 1), webmTrack(17, DIRTY));

    expect(served(WEBM, recording({ live: false, tags: 'end' }, DIRTY, element('ae', hiding)))).toBeUndefined();
  });
});
