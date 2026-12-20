// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { timeAxis } from './time-axis';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 20, 0, 0, 0);

const axisOf = (timeZone: string, span: number) => timeAxis({ timeZone, domain: [START, START + span], range: [0, 600] });
const labels = (timeZone: string, span: number) => axisOf(timeZone, span).ticks.map((tick) => tick.label);

describe('timeAxis', () => {
  it('labels ticks with wall-clock time of the display zone', () => {
    expect(labels('Asia/Tokyo', 6 * HOUR)).toEqual(['09:00', '12:00', '15:00']);
  });

  it('adds the date once the domain spans more than a day', () => {
    const multi = labels('Asia/Tokyo', 3 * 24 * HOUR);
    expect(multi.length).toBeGreaterThan(1);
    expect(multi.every((label) => /^\d\d\/\d\d \d\d:\d\d$/.test(label))).toBe(true);
  });

  it('keeps labels distinct for a 30 second domain', () => {
    const short = labels('Asia/Tokyo', 30_000);
    expect(short.length).toBeGreaterThan(0);
    expect(new Set(short).size).toBe(short.length);
  });

  it('keeps labels distinct for a zero-width domain', () => {
    const point = timeAxis({ timeZone: 'Asia/Tokyo', domain: [START, START], range: [0, 600] });
    expect(new Set(point.ticks.map((tick) => tick.label)).size).toBe(point.ticks.length);
    expect(point.x(START)).toBe(300);
    expect(point.ticks.every((tick) => Number.isFinite(tick.x))).toBe(true);
  });

  it('has no ticks when there is no data', () => {
    expect(timeAxis({ timeZone: 'Asia/Tokyo', domain: undefined, range: [0, 600] }).ticks).toEqual([]);
  });

  it('gives each tick its instant as an identity', () => {
    const ticks = axisOf('Asia/Tokyo', 6 * HOUR).ticks;
    expect(new Set(ticks.map((tick) => tick.at)).size).toBe(ticks.length);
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
    const axis = timeAxis({ timeZone: 'Asia/Tokyo', domain: [START, START + 6 * HOUR], range: [10, 610] });
    expect([axis.x(START), axis.x(START + 6 * HOUR)]).toEqual([10, 610]);
  });
});
