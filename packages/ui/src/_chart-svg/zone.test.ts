// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { formatZoned, shiftToZone, zoneOffsetMs } from './zone';

const T = Date.UTC(2026, 11, 20, 3, 4, 5); // 2026-12-20T03:04:05Z
const JULY = Date.UTC(2026, 6, 1, 12, 0, 0);

describe('zoneOffsetMs', () => {
  it('is +9h for Asia/Tokyo', () => expect(zoneOffsetMs('Asia/Tokyo', T)).toBe(9 * 3_600_000));
  it('is 0 for UTC', () => expect(zoneOffsetMs('UTC', T)).toBe(0));
  it('follows DST', () => {
    expect(zoneOffsetMs('America/New_York', T)).toBe(-5 * 3_600_000);
    expect(zoneOffsetMs('America/New_York', JULY)).toBe(-4 * 3_600_000);
  });
  it('ignores sub-second parts of the instant', () => expect(zoneOffsetMs('Asia/Tokyo', T + 789)).toBe(9 * 3_600_000));
});

describe('shiftToZone', () => {
  it('moves an instant by the zone offset', () => expect(shiftToZone('Asia/Tokyo', T)).toBe(T + 9 * 3_600_000));
});

describe('formatZoned', () => {
  it('writes the wall-clock time of the zone', () => {
    expect(formatZoned('Asia/Tokyo', T)).toBe('2026-12-20 12:04');
    expect(formatZoned('UTC', T)).toBe('2026-12-20 03:04');
  });
  it('gives the same text whatever the process time zone is', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/New_York';
    const inNewYork = formatZoned('Asia/Tokyo', T);
    process.env.TZ = 'UTC';
    const inUTC = formatZoned('Asia/Tokyo', T);
    process.env.TZ = before;
    expect([inNewYork, inUTC]).toEqual(['2026-12-20 12:04', '2026-12-20 12:04']);
  });
});
