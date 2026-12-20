import { describe, expect, it } from 'vitest';

import { formatInstant, formatRange } from './instant';

describe('formatInstant', () => {
  it('keeps the written offset', () => {
    expect(formatInstant('2026-12-20T00:00:00+09:00')).toBe('2026-12-20 00:00 +09:00');
  });

  it('prints Z as +00:00', () => {
    expect(formatInstant('2026-12-20T15:00:00Z')).toBe('2026-12-20 15:00 +00:00');
  });

  it('drops seconds and fractions, and keeps a negative offset', () => {
    expect(formatInstant('2026-12-20T08:30:45.123-05:30')).toBe('2026-12-20 08:30 -05:30');
  });
});

describe('formatInstant on text that is not an instant', () => {
  it.each(['not a time', 'x2026-12-20T00:00:00Z', '2026-12-20T00:00:00Zx', '2026-12-20T00:00:00'])('returns %s as it is', (text) => {
    expect(formatInstant(text)).toBe(text);
  });
});

describe('formatRange', () => {
  it('is empty for no instants', () => {
    expect(formatRange([])).toBe('');
  });

  it('joins the earliest and the latest with an en dash', () => {
    expect(formatRange(['2026-12-20T10:00:00+09:00', '2026-12-20T00:00:00+09:00', '2026-12-20T23:55:00+09:00'])).toBe('2026-12-20 00:00 +09:00–2026-12-20 23:55 +09:00');
  });

  it('compares instants, not strings, across offsets', () => {
    // 09:00+09:00 is 00:00Z, which is earlier than 01:00Z although "09" > "01" as text
    expect(formatRange(['2026-12-20T01:00:00Z', '2026-12-20T09:00:00+09:00'])).toBe('2026-12-20 09:00 +09:00–2026-12-20 01:00 +00:00');
  });

  it('prints one time when earliest and latest are the same instant', () => {
    expect(formatRange(['2026-12-20T00:00:00+09:00', '2026-12-20T00:00:00+09:00'])).toBe('2026-12-20 00:00 +09:00');
  });

  it('keeps the first spelling when spellings of one instant tie', () => {
    expect(formatRange(['2026-12-20T09:00:00+09:00', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z'])).toBe('2026-12-20 09:00 +09:00');
  });

  it('prints one time for one input', () => {
    expect(formatRange(['2026-12-20T00:00:00Z'])).toBe('2026-12-20 00:00 +00:00');
  });
});
