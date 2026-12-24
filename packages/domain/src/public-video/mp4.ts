import { zeros } from '../byte-patch';
import type { Patch } from '../byte-patch';
import { limited } from '../byte-scan';
import type { Need, Scan } from '../byte-scan';
import { collectPatches } from '../patch-scan';
import type { PatchScan } from '../patch-scan';
import { textAt, viewOf } from '../public-image/read-bytes';
import { boxIn, free, inside, keep, only, onlyPlain, walk } from './boxes';
import type { Box, Rules, Visit } from './boxes';
import { createFragmentSamples } from './fragment-samples';
import { createSampleRuns } from './sample-runs';
import { addTrackSamples } from './sample-tables';
import { createTableReader } from './table-reader';

// An MP4 with only what it takes to play it. What stays is listed by name; every other box becomes free space of the
// same size, so the offsets in the file (and Range requests) stay right. What stays loses its times and names. Of the
// media data (mdat) only the samples of the picture and the sound stay.

/** A question or two per box: hours of a recording in fragments of a second, and still less than a second of work. */
export const MAX_ASKED = 2 ** 19;

/** Gaps between the samples: one a second for the positions of an action camera, hardly any in other files. */
export const MAX_PATCHES = 65_536;

/** Most tracks fit; the tables of a longer one are only skipped. */
const TRACK_WINDOW_BYTES = 256 * 1024;

/** Reads `length` bytes of the body, all of which must be in the box. */
const bodyBytes = function* (box: Box, length: number): Scan<Uint8Array | undefined> {
  if (box.body + length > box.end) return undefined;
  return (yield { at: box.body, length }).subarray(0, length);
};

/** Creation and modification times: 32 bits each in version 0, 64 in version 1. */
const withoutTimes: Visit = function* (box) {
  const version = (yield* bodyBytes(box, 20))?.[0];
  switch (version) {
    case 0:
      yield zeros(box.body + 4, box.body + 12);
      return true;
    case 1:
      yield zeros(box.body + 4, box.body + 20);
      return true;
    default:
      return false;
  }
};

/** Only the handler type stays, not the vendor and the name around it. In a box without room the second patch ends before it starts, which collectPatches refuses. */
const withoutName: Visit = function* (box) {
  yield zeros(box.body + 4, box.body + 8);
  yield zeros(box.body + 12, box.end);
  return true;
};

/** Samples must be in this file; what follows the flag that says so could be a path. */
const reference: Visit = function* (box) {
  const isHere = (((yield* bodyBytes(box, 4))?.[3] ?? 0) & 1) === 1;
  yield zeros(box.body + 4, box.end);
  return isHere;
};

const setupIn = (...types: readonly string[]): Rules => {
  const plain = onlyPlain(...types);
  const wave = inside(onlyPlain('frma', 'esds', 'alac', 'enda'));
  return (type) => (type === 'wave' ? wave : plain(type));
};

/** How to start the decoder and how the picture or the channels are laid out. */
const CODEC_SETUP = setupIn(...'avcC hvcC av1C vpcC esds dOps dac3 dec3 dfLa alac btrt pasp colr clap fiel mdcv clli SmDm CoLL dvcC dvvC chnl srat pcmC'.split(' '));

/** Fixed fields of a picture entry; the vendor and the name of the encoder stand in them. */
const VIDEO_ENTRY_BYTES = 78;

const videoEntry: Visit = function* (box) {
  yield zeros(box.body + 8, box.body + 24);
  yield zeros(box.body + 42, box.body + 74);
  return yield* inside(CODEC_SETUP, VIDEO_ENTRY_BYTES)(box);
};

const SOUND_ENTRY_BYTES = 28;

/** QuickTime puts more fields into an entry of version 1 or 2, unless the list itself is of version 1 (then it is MP4's own). */
const extraSoundBytes = (listVersion: number, entryVersion: number): number => {
  if (listVersion !== 0) return 0;
  switch (entryVersion) {
    case 1:
      return 16;
    case 2:
      return 36;
    default:
      return 0;
  }
};

const soundEntry = (listVersion: number): Visit =>
  function* (box) {
    const fields = yield* bodyBytes(box, SOUND_ENTRY_BYTES);
    if (fields === undefined) return false;
    const fixed = SOUND_ENTRY_BYTES + extraSoundBytes(listVersion, viewOf(fields).getUint16(8));
    yield zeros(box.body + 10, box.body + 16);
    return yield* inside(CODEC_SETUP, fixed)(box);
  };

type Playing = 'vide' | 'soun';

const entryVisit = (handler: Playing, listVersion: number): Visit => {
  switch (handler) {
    case 'vide':
      return videoEntry;
    case 'soun':
      return soundEntry(listVersion);
    default: {
      const _exhaustive: never = handler;
      return _exhaustive;
    }
  }
};

/** Version, flags and count come before the entries, whose type names the codec. */
const descriptions = (handler: Playing): Visit =>
  function* (box) {
    const head = yield* bodyBytes(box, 8);
    if (head === undefined) return false;
    const visit = entryVisit(handler, head[0] ?? 0);
    return yield* walk(() => visit, box.body + 8, box.end);
  };

const SAMPLE_TABLES = 'stts ctts cslg stsc stsz stco co64 stss stps sdtp sgpd sbgp'.split(' ');

const trackRules = (handler: Playing): Rules => {
  const samples = onlyPlain(...SAMPLE_TABLES);
  const stsd = descriptions(handler);
  const media = only({
    vmhd: keep,
    smhd: keep,
    dinf: inside(only({ dref: inside(() => reference, 8) })),
    stbl: inside((type) => (type === 'stsd' ? stsd : samples(type))),
  });
  return only({
    tkhd: withoutTimes,
    edts: inside(onlyPlain('elst')),
    mdia: inside(only({ mdhd: withoutTimes, hdlr: withoutName, minf: inside(media) })),
  });
};

const handlerOf = function* (trak: Box): Scan<string | undefined> {
  yield { at: trak.start, length: Math.min(trak.end - trak.start, TRACK_WINDOW_BYTES) };
  const hdlr = yield* boxIn(['mdia', 'hdlr'], trak.body, trak.end);
  const head = hdlr === undefined ? undefined : yield* bodyBytes(hdlr, 12);
  return head === undefined ? undefined : textAt(head, 8, 4);
};

type Index = { readonly fragmented: boolean };

/** What the walk of one file learns on its way: the samples to keep, wherever they are listed. */
const createSamples = () => {
  const read = createTableReader();
  const runs = createSampleRuns();
  return { read, runs, fragments: createFragmentSamples(read, runs) };
};

type Samples = ReturnType<typeof createSamples>;

const visitIndex = function* (moov: Box, { read, runs, fragments }: Samples): Generator<Need | Patch, Index | undefined, Uint8Array> {
  let plays = false;
  let hasOther = false;
  let fragmented = false;
  const defaults = inside(only({ mehd: keep, trex: fragments.defaults }));
  const understood = yield* walk(
    only({
      mvhd: withoutTimes,
      *trak(box) {
        const handler = yield* handlerOf(box);
        switch (handler) {
          case undefined:
            return false;
          case 'vide':
          case 'soun':
            plays = true;
            return (yield* addTrackSamples(box, read, runs)) && (yield* inside(trackRules(handler))(box));
          default:
            // Positions, subtitles, time codes: the track goes, and nothing keeps its samples.
            hasOther = true;
            yield free(box);
            return true;
        }
      },
      *mvex(box) {
        fragmented = true;
        return yield* defaults(box);
      },
    }),
    moov.body,
    moov.end,
  );
  // A fragment does not say whether its track plays, so there every track must.
  return understood && plays && !(fragmented && hasOther) ? { fragmented } : undefined;
};

const fragmentVisit = (fragments: Samples['fragments']): Visit => {
  const track = inside(only({ tfhd: fragments.header, tfdt: keep, trun: fragments.samples, sbgp: keep, sgpd: keep }));
  const parts = inside(
    only({
      mfhd: keep,
      traf(box) {
        fragments.startTrack();
        return track(box);
      },
    }),
  );
  return (moof) => {
    fragments.startFragment(moof);
    return parts(moof);
  };
};

const scanFile = function* (size: number): PatchScan {
  const samples = createSamples();
  const fragment = fragmentVisit(samples.fragments);
  const media = new Set<Box>();
  let index: Index | undefined;
  const understood = yield* walk(
    only({
      ftyp: keep,
      // oxlint-disable-next-line require-yield -- what to blank is known once every sample is
      *mdat(box) {
        media.add(box);
        return true;
      },
      sidx: keep,
      ssix: keep,
      styp: keep,
      mfra: inside(onlyPlain('tfra', 'mfro')),
      *moov(box) {
        // Which of two indexes plays is up to the player.
        if (index !== undefined) return false;
        index = yield* visitIndex(box, samples);
        return index !== undefined;
      },
      *moof(box) {
        return index?.fragmented === true && (yield* fragment(box));
      },
    }),
    0,
    size,
  );
  if (!understood || index === undefined) return false;
  yield* samples.runs.gapsIn(Array.from(media, ({ body, end }) => ({ start: body, end })));
  return true;
};

/** What to overwrite so that the file only plays; undefined when it cannot be read to its end within the bounds. */
export const mp4Patches = (size: number): Scan<readonly Patch[] | undefined> => limited(collectPatches(scanFile(size), size, MAX_PATCHES), MAX_ASKED);
