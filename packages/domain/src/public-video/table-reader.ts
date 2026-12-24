import type { Scan } from '../byte-scan';
import type { Box } from './boxes';

/** One sample table is held whole: half a million samples, more than two hours of 60 a second. */
export const MAX_TABLE_BYTES = 2 * 1024 * 1024;

/** All tables of a file together, however many tracks and fragments it has. */
export const MAX_FILE_TABLE_BYTES = 8 * 1024 * 1024;

export type ReadTable = (box: Box) => Scan<Uint8Array | undefined>;

/** Reads the bodies of the tables of one file; undefined for a table past the bounds. */
export const createTableReader = (): ReadTable => {
  let left = MAX_FILE_TABLE_BYTES;
  return function* ({ body, end }) {
    const length = end - body;
    if (length > MAX_TABLE_BYTES || length > left) return undefined;
    left = left - length;
    return (yield { at: body, length }).subarray(0, length);
  };
};
