import { zeros } from '../byte-patch';
import type { Patch } from '../byte-patch';

// Which bytes of a movie its samples take. A long movie has hundreds of thousands of chunks, so these are plain numbers.

/** Two hours of 30 pictures a second with sound, when every sample is a chunk of its own. */
export const MAX_RUNS = 2 ** 19;

const FIRST_ROOM = 1024;

type Stretch = { readonly start: number; readonly end: number };

const grown = (numbers: Float64Array<ArrayBuffer>): Float64Array<ArrayBuffer> => {
  const larger = new Float64Array(numbers.length * 2);
  larger.set(numbers);
  return larger;
};

/** Stretches that cover the same bytes as the runs, in order of both ends: sorted apart from each other, the nth end closes as many runs as the nth start opened. */
const inOrder = function* (starts: Float64Array, ends: Float64Array): Generator<Stretch, void> {
  for (const [index, end] of ends.entries()) yield { start: starts[index] ?? end, end };
};

export const createSampleRuns = () => {
  let starts = new Float64Array(FIRST_ROOM);
  let ends = new Float64Array(FIRST_ROOM);
  let count = 0;

  /** Adds the bytes [start, end); false when there are too many runs. */
  const add = (start: number, end: number): boolean => {
    if (start === end) return true;
    if (ends[count - 1] === start) {
      ends[count - 1] = end;
      return true;
    }
    if (count === MAX_RUNS) return false;
    if (count === starts.length) {
      starts = grown(starts);
      ends = grown(ends);
    }
    starts[count] = start;
    ends[count] = end;
    count = count + 1;
    return true;
  };

  /** Zeros over what no sample takes of each range. The ranges are in order and apart from each other. */
  const gapsIn = function* (ranges: Iterable<Stretch>): Generator<Patch, void> {
    const runs = inOrder(starts.subarray(0, count).sort(), ends.subarray(0, count).sort());
    let run = runs.next();
    for (const { start, end } of ranges) {
      let at = start;
      while (at < end && run.done !== true) {
        const until = Math.min(run.value.start, end);
        if (until > at) yield zeros(at, until);
        at = Math.max(at, run.value.end);
        // A run that goes on behind this range may reach into the next one.
        if (at < end) run = runs.next();
      }
      if (at < end) yield zeros(at, end);
    }
  };

  return { add, gapsIn };
};

export type SampleRuns = ReturnType<typeof createSampleRuns>;
