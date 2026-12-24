import type { Scan } from '../byte-scan';
import { viewOf } from '../public-image/read-bytes';
import type { Box } from './boxes';
import type { SampleRuns } from './sample-runs';
import type { ReadTable } from './table-reader';

// Where the samples of a movie in fragments lie (ISO/IEC 14496-12, 8.8): tfhd says where the data of a track fragment
// starts, each trun adds a run of samples, and trex has the size of a sample that neither of them gives.

const FLAGS_MASK = 0xff_ffff;

const TFHD = { BASE: 0x1, DESCRIPTION: 0x2, DURATION: 0x8, SIZE: 0x10, BASE_IS_MOOF: 0x2_0000 } as const;
const TRUN = { OFFSET: 0x1, FIRST_FLAGS: 0x4, DURATION: 0x100, SIZE: 0x200, FLAGS: 0x400, SHIFT: 0x800 } as const;

const TREX_BYTES = 24;
/** Version and flags, then the track ID (tfhd) or the number of samples (trun). */
const HEAD_BYTES = 8;

/** The bytes that the optional fields of 32 bits among `fields` take. */
const bytesOf = (flags: number, ...fields: readonly number[]): number => fields.filter((field) => (flags & field) !== 0).length * 4;

type Run = { readonly offset: number | undefined; readonly bytes: number };

const runOf = (body: Uint8Array, defaultSize: number): Run | undefined => {
  if (body.length < HEAD_BYTES) return undefined;
  const view = viewOf(body);
  const flags = view.getUint32(0) & FLAGS_MASK;
  const count = view.getUint32(4);
  const first = HEAD_BYTES + bytesOf(flags, TRUN.OFFSET, TRUN.FIRST_FLAGS);
  const width = bytesOf(flags, TRUN.DURATION, TRUN.SIZE, TRUN.FLAGS, TRUN.SHIFT);
  if (first + count * width > body.length) return undefined;
  const offset = (flags & TRUN.OFFSET) === 0 ? undefined : view.getInt32(HEAD_BYTES);
  if ((flags & TRUN.SIZE) === 0) return { offset, bytes: count * defaultSize };
  let bytes = 0;
  for (let at = first + bytesOf(flags, TRUN.DURATION); at < first + count * width; at = at + width) bytes = bytes + view.getUint32(at);
  return { offset, bytes };
};

type TrackFragment = { readonly base: number | undefined; readonly isFromMoof: boolean; readonly size: number };

const trackFragmentOf = (body: Uint8Array, sizes: ReadonlyMap<number, number>): TrackFragment | undefined => {
  if (body.length < HEAD_BYTES) return undefined;
  const view = viewOf(body);
  const flags = view.getUint32(0) & FLAGS_MASK;
  const size = sizes.get(view.getUint32(4));
  const baseBytes = (flags & TFHD.BASE) === 0 ? 0 : 8;
  const sizeAt = HEAD_BYTES + baseBytes + bytesOf(flags, TFHD.DESCRIPTION, TFHD.DURATION);
  if (size === undefined || sizeAt + bytesOf(flags, TFHD.SIZE) > body.length) return undefined;
  return {
    base: baseBytes === 0 ? undefined : view.getUint32(HEAD_BYTES) * 2 ** 32 + view.getUint32(HEAD_BYTES + 4),
    isFromMoof: (flags & TFHD.BASE_IS_MOOF) !== 0,
    size: (flags & TFHD.SIZE) === 0 ? size : view.getUint32(sizeAt),
  };
};

export const createFragmentSamples = (read: ReadTable, runs: SampleRuns) => {
  const sizes = new Map<number, number>();
  let moofAt = 0;
  /** Where the run before ended: the next one starts there unless it says otherwise. */
  let next = 0;
  let base = 0;
  let size: number | undefined;

  /** The size of a sample of one track, unless a fragment has its own. */
  const defaults = function* (trex: Box): Scan<boolean> {
    const body = yield* read(trex);
    if (body === undefined || body.length < TREX_BYTES) return false;
    sizes.set(viewOf(body).getUint32(4), viewOf(body).getUint32(16));
    return true;
  };

  const startFragment = ({ start }: Box): void => {
    moofAt = start;
    next = start;
  };

  const startTrack = (): void => {
    size = undefined;
  };

  const header = function* (tfhd: Box): Scan<boolean> {
    const body = yield* read(tfhd);
    const fragment = body === undefined ? undefined : trackFragmentOf(body, sizes);
    if (fragment === undefined) return false;
    size = fragment.size;
    base = fragment.base ?? (fragment.isFromMoof ? moofAt : next);
    next = base;
    return true;
  };

  const samples = function* (trun: Box): Scan<boolean> {
    const body = yield* read(trun);
    const run = body === undefined || size === undefined ? undefined : runOf(body, size);
    if (run === undefined) return false;
    const start = run.offset === undefined ? next : base + run.offset;
    next = start + run.bytes;
    return runs.add(start, next);
  };

  return { defaults, startFragment, startTrack, header, samples };
};
