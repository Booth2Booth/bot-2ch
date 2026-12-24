import type { Scan } from '../byte-scan';
import { viewOf } from '../public-image/read-bytes';
import { boxIn } from './boxes';
import type { Box } from './boxes';
import type { SampleRuns } from './sample-runs';
import type { ReadTable } from './table-reader';

// Where the samples of a track lie: chunks at the offsets of stco (co64), each with as many samples as stsc says, each
// sample as long as stsz says.

/** Version and flags, then what the table starts with. */
const FLAGS_BYTES = 4;

/** `field`: how many bytes into the entry the number stands. */
type Table = { readonly count: number; readonly at: (index: number, field?: number) => number };

/** Entries of `width` bytes after a count that stands `countAt` into the body. */
const tableOf = (body: Uint8Array, countAt: number, width: number, read: (view: DataView, at: number) => number): Table | undefined => {
  if (body.length < countAt + 4) return undefined;
  const view = viewOf(body);
  const count = view.getUint32(countAt);
  const first = countAt + 4;
  return first + count * width > body.length ? undefined : { count, at: (index, field = 0) => read(view, first + index * width + field) };
};

/** Where an entry of stsc says how many samples each of its chunks holds. */
const SAMPLES_FIELD = 4;

const u32: (view: DataView, at: number) => number = (view, at) => view.getUint32(at);
const u64: (view: DataView, at: number) => number = (view, at) => view.getUint32(at) * 2 ** 32 + view.getUint32(at + 4);

type Sizes = { readonly count: number; readonly total: (first: number, samples: number) => number };

const sumOf = (table: Table, first: number, samples: number): number => {
  let total = 0;
  for (let index = first; index < first + samples; index = index + 1) total = total + table.at(index);
  return total;
};

/** One size for all samples, or a table of them. */
const sizesOf = (body: Uint8Array): Sizes | undefined => {
  if (body.length < FLAGS_BYTES + 8) return undefined;
  const view = viewOf(body);
  const size = view.getUint32(FLAGS_BYTES);
  if (size !== 0) return { count: view.getUint32(FLAGS_BYTES + 4), total: (_first, samples) => samples * size };
  const table = tableOf(body, FLAGS_BYTES + 4, 4, u32);
  return table === undefined ? undefined : { count: table.count, total: (first, samples) => sumOf(table, first, samples) };
};

type Tables = { readonly runs: Table; readonly sizes: Sizes; readonly offsets: Table };

const tablesOf = function* (stbl: Box, read: ReadTable): Scan<Tables | undefined> {
  const table = function* (type: string): Scan<Uint8Array | undefined> {
    const box = yield* boxIn([type], stbl.body, stbl.end);
    return box === undefined ? undefined : yield* read(box);
  };
  const [stsc, stsz, stco, co64] = [yield* table('stsc'), yield* table('stsz'), yield* table('stco'), yield* table('co64')];
  const runs = stsc && tableOf(stsc, FLAGS_BYTES, 12, u32);
  const sizes = stsz && sizesOf(stsz);
  const offsets = (stco && tableOf(stco, FLAGS_BYTES, 4, u32)) ?? (co64 && tableOf(co64, FLAGS_BYTES, 8, u64));
  return runs && sizes && offsets && { runs, sizes, offsets };
};

/** Whether the runs start at the first chunk, end with the last one and hold every sample. Chunks are numbered from 1. */
const agree = ({ runs, sizes, offsets }: Tables): boolean => {
  let samples = 0;
  let next = 1;
  for (let run = 0; run < runs.count; run = run + 1) {
    if (runs.at(run) !== next) return false;
    next = run + 1 < runs.count ? runs.at(run + 1) : offsets.count + 1;
    if (next < runs.at(run)) return false;
    samples = samples + (next - runs.at(run)) * runs.at(run, SAMPLES_FIELD);
  }
  return next === offsets.count + 1 && samples === sizes.count;
};

/** Adds every chunk of the tables; false when there are too many. */
const addChunks = ({ runs, sizes, offsets }: Tables, taken: SampleRuns): boolean => {
  let run = 0;
  let sample = 0;
  for (let chunk = 0; chunk < offsets.count; chunk = chunk + 1) {
    while (run + 1 < runs.count && runs.at(run + 1) === chunk + 1) run = run + 1;
    const samples = runs.at(run, SAMPLES_FIELD);
    const start = offsets.at(chunk);
    if (!taken.add(start, start + sizes.total(sample, samples))) return false;
    sample = sample + samples;
  }
  return true;
};

/** Adds the bytes of every sample of the track; false when its tables cannot be followed. */
export const addTrackSamples = function* (trak: Box, read: ReadTable, taken: SampleRuns): Scan<boolean> {
  const stbl = yield* boxIn(['mdia', 'minf', 'stbl'], trak.body, trak.end);
  const tables = stbl === undefined ? undefined : yield* tablesOf(stbl, read);
  return tables !== undefined && agree(tables) && addChunks(tables, taken);
};
