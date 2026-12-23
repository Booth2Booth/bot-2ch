import { describe, expect, it } from 'vitest';
import { MAX_RANGE_CHARS, parseByteRange } from './byte-range';
import type { ByteRange } from './byte-range';
import { cpuTime, LINEAR_MS } from './cpu-time.fixture';

const full: ByteRange = { kind: 'full' };
const unsatisfiable: ByteRange = { kind: 'unsatisfiable' };
const partial = (offset: number, length: number): ByteRange => ({ kind: 'partial', offset, length });

describe('parseByteRange (RFC 9110 §14, one range)', () => {
  it.each<{ header: string | undefined; size: number; expected: ByteRange }>([
    { header: undefined, size: 100, expected: full },
    { header: '', size: 100, expected: full },
    { header: 'bytes=0-9', size: 100, expected: partial(0, 10) },
    { header: 'bytes=10-19', size: 100, expected: partial(10, 10) },
    { header: 'bytes=99-99', size: 100, expected: partial(99, 1) },
    { header: 'bytes=0-0', size: 100, expected: partial(0, 1) },
    { header: 'bytes=50-', size: 100, expected: partial(50, 50) },
    { header: 'bytes=0-', size: 100, expected: partial(0, 100) },
    { header: 'bytes=90-200', size: 100, expected: partial(90, 10) },
    { header: 'bytes=0-99', size: 100, expected: partial(0, 100) },
    { header: 'bytes=0-100', size: 100, expected: partial(0, 100) },
    { header: 'bytes=-10', size: 100, expected: partial(90, 10) },
    { header: 'bytes=-100', size: 100, expected: partial(0, 100) },
    { header: 'bytes=-500', size: 100, expected: partial(0, 100) },
    { header: 'bytes=-1', size: 100, expected: partial(99, 1) },
    { header: ' bytes = 5 - 9 ', size: 100, expected: partial(5, 5) },
    { header: 'Bytes=5-9', size: 100, expected: partial(5, 5) },
    { header: 'bytes=100-', size: 100, expected: unsatisfiable },
    { header: 'bytes=100-200', size: 100, expected: unsatisfiable },
    { header: 'bytes=-0', size: 100, expected: unsatisfiable },
    { header: 'bytes=0-', size: 0, expected: unsatisfiable },
    { header: 'bytes=-5', size: 0, expected: unsatisfiable },
    { header: 'bytes=9-5', size: 100, expected: full },
    { header: 'bytes=0-9,20-29', size: 100, expected: full },
    { header: 'items=0-9', size: 100, expected: full },
    { header: 'bytes=a-9', size: 100, expected: full },
    { header: 'bytes=0-9x', size: 100, expected: full },
    { header: 'bytes=-', size: 100, expected: full },
    { header: 'bytes=', size: 100, expected: full },
    { header: 'bytes=1.5-9', size: 100, expected: full },
    { header: 'bytes=99999999999999999999-', size: 100, expected: full },
    { header: 'bytes=0-99999999999999999999', size: 100, expected: full },
    { header: 'xbytes=0-9', size: 100, expected: full },
    { header: 'bytes=  5  -  9', size: 100, expected: partial(5, 5) },
    { header: 'bytes=  -  9', size: 100, expected: partial(91, 9) },
    { header: 'bytes=5 5-9', size: 100, expected: full },
  ])('$header of $size bytes', ({ header, size, expected }) => {
    expect(parseByteRange(header, size)).toEqual(expected);
  });

  it('reads a header of up to MAX_RANGE_CHARS characters; a longer one is the whole object', () => {
    const padded = (chars: number): string => `bytes=0-9${' '.repeat(chars - 9)}`;
    expect(MAX_RANGE_CHARS).toBe(128);
    expect(parseByteRange(padded(MAX_RANGE_CHARS), 100)).toEqual(partial(0, 10));
    expect(parseByteRange(padded(MAX_RANGE_CHARS + 1), 100)).toEqual(full);
  });

  it('spends no time on a long header', () => {
    expect(cpuTime(() => parseByteRange(`bytes=${' '.repeat(65_536)}x`, 100))).toBeLessThan(LINEAR_MS);
  });
});
