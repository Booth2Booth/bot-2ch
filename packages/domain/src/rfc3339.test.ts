import { describe, expect, it } from 'vitest';

import { DISPLAY_TIME_ZONE } from './display-time-zone';
import { toRFC3339 } from './rfc3339';

describe('toRFC3339', () => {
  it('prints an instant in the display zone with milliseconds and the +09:00 offset', () => {
    expect(toRFC3339(Date.UTC(2026, 11, 20, 15, 4, 5, 6), DISPLAY_TIME_ZONE)).toBe('2026-12-21T00:04:05.006+09:00');
  });

  it('prints the epoch', () => {
    expect(toRFC3339(0, DISPLAY_TIME_ZONE)).toBe('1970-01-01T09:00:00.000+09:00');
  });

  it('prints an instant before the epoch', () => {
    expect(toRFC3339(-1, DISPLAY_TIME_ZONE)).toBe('1970-01-01T08:59:59.999+09:00');
  });

  it('drops a fraction of a millisecond toward zero, as Date does', () => {
    expect(toRFC3339(1.7, DISPLAY_TIME_ZONE)).toBe('1970-01-01T09:00:00.001+09:00');
    expect(toRFC3339(-1.7, DISPLAY_TIME_ZONE)).toBe('1970-01-01T08:59:59.999+09:00');
  });

  it('prints UTC with +00:00', () => {
    expect(toRFC3339(Date.UTC(2026, 11, 20, 15, 4, 5, 6), 'UTC')).toBe('2026-12-20T15:04:05.006+00:00');
  });

  it('prints a negative offset of another zone', () => {
    expect(toRFC3339(Date.UTC(2026, 11, 20, 15, 4, 5, 6), 'America/New_York')).toBe('2026-12-20T10:04:05.006-05:00');
  });

  it('reads back as the same instant', () => {
    const instant = Date.UTC(2026, 6, 1, 23, 59, 59, 999);
    expect(Date.parse(toRFC3339(instant, DISPLAY_TIME_ZONE))).toBe(instant);
  });
});

describe('DISPLAY_TIME_ZONE', () => {
  it('is Asia/Tokyo', () => {
    expect(DISPLAY_TIME_ZONE).toBe('Asia/Tokyo');
  });
});
