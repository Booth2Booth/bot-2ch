import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { AttachmentTooLargeError } from './errors';
import { LARGE_PART_BYTES, MAX_UPLOAD_PARTS, MIN_PART_BYTES, PART_BYTES, PART_URLS_PAGE, checkPartNumbers, pageAt, partLength, partPage, planOf, planParts } from './part-plan';
import { ValidationError } from './errors';

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

describe('part plan constants (R2 multipart limits)', () => {
  it('keeps every part but the last at or over R2 minimum', () => {
    expect([MIN_PART_BYTES, PART_BYTES, MAX_UPLOAD_PARTS]).toEqual([5 * MiB, 8 * MiB, 10_000]);
  });

  it('cuts a file over 1 GiB into 64 MiB parts', () => {
    expect(LARGE_PART_BYTES).toBe(64 * MiB);
  });
});

describe('planParts', () => {
  it.each([
    { bytes: 1, expected: { partBytes: 8 * MiB, partCount: 1 } },
    { bytes: 8 * MiB, expected: { partBytes: 8 * MiB, partCount: 1 } },
    { bytes: 8 * MiB + 1, expected: { partBytes: 8 * MiB, partCount: 2 } },
    { bytes: 50 * MiB, expected: { partBytes: 8 * MiB, partCount: 7 } },
    { bytes: GiB, expected: { partBytes: 8 * MiB, partCount: 128 } },
    { bytes: GiB + 1, expected: { partBytes: 64 * MiB, partCount: 17 } },
    { bytes: 20 * GiB, expected: { partBytes: 64 * MiB, partCount: 320 } },
    { bytes: 640_000 * MiB, expected: { partBytes: 64 * MiB, partCount: 10_000 } },
    { bytes: 640_000 * MiB + 1, expected: { partBytes: 65 * MiB, partCount: 9847 } },
  ])('$bytes bytes', ({ bytes, expected }) => {
    expect(planParts(bytes, Number.MAX_SAFE_INTEGER)).toEqual(ok(expected));
  });

  it('refuses a size over the limit', () => {
    expect(planParts(101, 100)).toEqual(err(new AttachmentTooLargeError(101, 100)));
    expect(planParts(100, 100)).toEqual(ok({ partBytes: 8 * MiB, partCount: 1 }));
  });
});

describe('partLength', () => {
  const plan = { partBytes: 8 * MiB, partCount: 3 };
  it.each([
    { partNumber: 1, expected: 8 * MiB },
    { partNumber: 2, expected: 8 * MiB },
    { partNumber: 3, expected: 20 * MiB - 16 * MiB },
  ])('part $partNumber of 20 MiB', ({ partNumber, expected }) => {
    expect(partLength(plan, 20 * MiB, partNumber)).toBe(expected);
  });
});

describe('checkPartNumbers (complete_attachment_upload must name every part once)', () => {
  const missing = (count: number) => err(new ValidationError([{ path: 'parts', message: `give every part from 1 to ${count} exactly once` }]));

  it.each([
    { numbers: [1], bytes: 1, expected: ok(undefined) },
    { numbers: [1, 2, 3], bytes: 20 * MiB, expected: ok(undefined) },
    { numbers: [3, 1, 2], bytes: 20 * MiB, expected: ok(undefined) },
    { numbers: [1, 2], bytes: 20 * MiB, expected: missing(3) },
    { numbers: [1, 2, 3, 4], bytes: 20 * MiB, expected: missing(3) },
    { numbers: [1, 1, 3], bytes: 20 * MiB, expected: missing(3) },
    { numbers: [2, 3, 4], bytes: 20 * MiB, expected: missing(3) },
    { numbers: [0, 1, 2], bytes: 20 * MiB, expected: missing(3) },
    { numbers: [], bytes: 1, expected: missing(1) },
  ])('$numbers for $bytes bytes', ({ numbers, bytes, expected }) => {
    expect(checkPartNumbers(numbers, bytes)).toEqual(expected);
  });
});

describe('planOf (the plan of a recorded session, whatever the limit is now)', () => {
  it('is the plan planParts gives under any limit', () => {
    expect([planOf(20 * MiB), planOf(20 * GiB)]).toEqual([
      { partBytes: 8 * MiB, partCount: 3 },
      { partBytes: 64 * MiB, partCount: 320 },
    ]);
  });
});

describe('pageAt / partPage (presigned part URLs, PART_URLS_PAGE at a time)', () => {
  it('lists 100 URLs per page', () => {
    expect(PART_URLS_PAGE).toBe(100);
  });

  it.each([
    { partCount: 1, from: 1, expected: { from: 1, count: 1, nextPart: null } },
    { partCount: 100, from: 1, expected: { from: 1, count: 100, nextPart: null } },
    { partCount: 101, from: 1, expected: { from: 1, count: 100, nextPart: 101 } },
    { partCount: 101, from: 101, expected: { from: 101, count: 1, nextPart: null } },
    { partCount: 320, from: 1, expected: { from: 1, count: 100, nextPart: 101 } },
    { partCount: 320, from: 201, expected: { from: 201, count: 100, nextPart: 301 } },
    { partCount: 320, from: 301, expected: { from: 301, count: 20, nextPart: null } },
    { partCount: 320, from: 320, expected: { from: 320, count: 1, nextPart: null } },
    { partCount: 320, from: 150, expected: { from: 150, count: 100, nextPart: 250 } },
  ])('$from of $partCount', ({ partCount, from, expected }) => {
    const plan = { partBytes: 64 * MiB, partCount };
    expect(pageAt(plan, from)).toEqual(expected);
    expect(partPage(plan, from)).toEqual(ok(expected));
  });

  it.each([0, 321, -1, 1.5])('refuses from_part %s outside 1..320', (from) => {
    expect(partPage({ partBytes: 64 * MiB, partCount: 320 }, from)).toEqual(err(new ValidationError([{ path: 'from_part', message: 'give a part number from 1 to 320' }])));
  });
});
