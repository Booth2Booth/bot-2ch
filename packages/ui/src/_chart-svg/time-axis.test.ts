// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { timeAxis } from './time-axis';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 20, 0, 0, 0);

const labels = (timeZone: string, span: number) => timeAxis({ timeZone, domain: [START, START + span], range: [0, 600], count: 4 }).ticks.map((tick) => tick.label);

describe('timeAxis', () => {
  it('labels ticks with wall-clock time of the display zone', () => {
    expect(labels('Asia/Tokyo', 6 * HOUR)).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00']);
  });

  it('adds the date once the domain spans more than a day', () => {
    expect(labels('Asia/Tokyo', 3 * 24 * HOUR).every((label) => /^\d\d-\d\d \d\d:\d\d$/.test(label))).toBe(true);
  });

  it('gives the same ticks under any process time zone', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/New_York';
    const inNewYork = labels('Asia/Tokyo', 6 * HOUR);
    process.env.TZ = 'UTC';
    const inUTC = labels('Asia/Tokyo', 6 * HOUR);
    process.env.TZ = before;
    expect(inNewYork).toEqual(inUTC);
  });

  it('maps the domain ends to the range ends', () => {
    const axis = timeAxis({ timeZone: 'Asia/Tokyo', domain: [START, START + 6 * HOUR], range: [10, 610], count: 4 });
    expect([axis.x(START), axis.x(START + 6 * HOUR)]).toEqual([10, 610]);
  });

  it('keeps a zero-width domain finite', () => {
    const axis = timeAxis({ timeZone: 'Asia/Tokyo', domain: [START, START], range: [0, 600], count: 4 });
    expect(Number.isFinite(axis.x(START))).toBe(true);
    expect(axis.x(START)).toBe(300);
    expect(axis.ticks.every((tick) => Number.isFinite(tick.x))).toBe(true);
  });
});
