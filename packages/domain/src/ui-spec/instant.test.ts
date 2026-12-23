import { describe, expect, it } from 'vitest';

import { formatInstant, formatRange, isRFC3339, looksLikeRFC3339, parseInstant } from './instant';

describe('looksLikeRFC3339', () => {
  it.each(['2026-02-30T00:00:00Z', '2026-12-20T24:00:00.123+09:00', '2026-13-01t00:00:00.5z', '2026-12-20T00:00:00-24:00'])('accepts %s', (text) => {
    expect(looksLikeRFC3339(text)).toBe(true);
  });

  it.each([
    '202-12-20T00:00:00Z',
    '2026-1-20T00:00:00Z',
    '2026-12-2T00:00:00Z',
    '2026-12-20 00:00:00Z',
    '2026-12-20T0:00:00Z',
    '2026-12-20T00:0:00Z',
    '2026-12-20T00:00:0Z',
    '2026-12-20T00:00:00',
    '2026-12-20T00:00:00.Z',
    '2026-12-20T00:00:00x5Z',
    '2026-12-20T00:00:00+0900',
    '2026-12-20T00:00:00+9:00',
    '2026-12-20T00:00:00+09:0',
    'x2026-12-20T00:00:00Z',
    '2026-12-20T00:00:00Zx',
  ])('rejects %s', (text) => {
    expect(looksLikeRFC3339(text)).toBe(false);
  });
});

describe('isRFC3339', () => {
  it.each([
    '2026-12-20T00:00:00Z',
    '2026-12-20T00:00:00+09:00',
    '2026-12-20T08:30:45.123-05:30',
    '2026-12-20T00:00:00.123456789Z',
    '2026-12-20t00:00:00z',
    '2026-12-20T00:00:00z',
    '2026-12-20t00:00:00+09:00',
    '2024-02-29T00:00:00Z',
    '2026-12-20T23:59:59+23:59',
  ])('accepts %s', (text) => {
    expect(isRFC3339(text)).toBe(true);
  });

  it.each([
    ['no seconds', '2026-12-20T00:00+09:00'],
    ['no offset', '2026-12-20T00:00:00'],
    ['an offset without a colon', '2026-12-20T00:00:00+0900'],
    ['an offset without minutes', '2026-12-20T00:00:00+09'],
    ['a space for T', '2026-12-20 00:00:00Z'],
    ['a fraction without digits', '2026-12-20T00:00:00.Z'],
    ['hour 24', '2026-12-20T24:00:00Z'],
    ['minute 60', '2026-12-20T00:60:00Z'],
    ['a leap second', '2026-12-20T23:59:60Z'],
    ['month 13', '2026-13-01T00:00:00Z'],
    ['February 30', '2026-02-30T00:00:00Z'],
    ['February 29 of a common year', '2026-02-29T00:00:00Z'],
    ['April 31', '2026-04-31T00:00:00Z'],
    ['an offset of 24 hours', '2026-12-20T00:00:00+24:00'],
    ['a date only', '2026-12-20'],
    ['text around it', 'x2026-12-20T00:00:00Z'],
    ['not a time', 'not a time'],
  ])('rejects %s', (_, text) => {
    expect(isRFC3339(text)).toBe(false);
  });
});

describe('parseInstant', () => {
  it('reads the instant across offsets', () => {
    expect(parseInstant('2026-12-20T09:00:00+09:00')).toBe(Date.UTC(2026, 11, 20, 0, 0, 0));
  });

  it('reads lowercase t and z', () => {
    expect(parseInstant('2026-12-20t00:00:00.5z')).toBe(Date.UTC(2026, 11, 20, 0, 0, 0, 500));
  });
});

describe('formatInstant', () => {
  it('keeps the written offset', () => {
    expect(formatInstant('2026-12-20T00:00:00+09:00')).toBe('2026-12-20T00:00:00+09:00');
  });

  it('prints Z as +00:00', () => {
    expect(formatInstant('2026-12-20T15:00:00Z')).toBe('2026-12-20T15:00:00+00:00');
  });

  it('drops the fraction, and keeps a negative offset', () => {
    expect(formatInstant('2026-12-20T08:30:45.123-05:30')).toBe('2026-12-20T08:30:45-05:30');
  });

  it('drops the fraction without rounding up to the next second', () => {
    expect(formatInstant('2026-12-31T23:59:59.999+09:00')).toBe('2026-12-31T23:59:59+09:00');
  });

  it('keeps an offset of a few minutes', () => {
    expect(formatInstant('2026-12-20T00:00:00+00:15')).toBe('2026-12-20T00:00:00+00:15');
    expect(formatInstant('2026-12-20T00:00:00-00:01')).toBe('2026-12-20T00:00:00-00:01');
  });

  it('prints lowercase t and z in upper case', () => {
    expect(formatInstant('2026-12-20t15:00:00z')).toBe('2026-12-20T15:00:00+00:00');
  });

  it('prints a time before the epoch', () => {
    expect(formatInstant('1969-12-31T23:59:59.5+09:00')).toBe('1969-12-31T23:59:59+09:00');
  });
});

describe('formatInstant on text that is not an instant', () => {
  it.each(['not a time', 'x2026-12-20T00:00:00Z', '2026-12-20T00:00:00Zx', '2026-12-20T00:00:00', '2026-02-30T00:00:00Z'])('returns %s as it is', (text) => {
    expect(formatInstant(text)).toBe(text);
  });
});

describe('formatRange', () => {
  it('is empty for no instants', () => {
    expect(formatRange([])).toBe('');
  });

  it('joins the earliest and the latest with a slash, as an ISO 8601 interval', () => {
    expect(formatRange(['2026-12-20T10:00:00+09:00', '2026-12-20T00:00:00+09:00', '2026-12-20T23:55:00+09:00'])).toBe('2026-12-20T00:00:00+09:00/2026-12-20T23:55:00+09:00');
  });

  it('compares instants, not strings, across offsets', () => {
    // 09:00+09:00 is 00:00Z, which is earlier than 01:00Z although "09" > "01" as text
    expect(formatRange(['2026-12-20T01:00:00Z', '2026-12-20T09:00:00+09:00'])).toBe('2026-12-20T09:00:00+09:00/2026-12-20T01:00:00+00:00');
  });

  it('compares lowercase spellings as instants', () => {
    expect(formatRange(['2026-12-20t01:00:00z', '2026-12-20t09:00:00+09:00'])).toBe('2026-12-20T09:00:00+09:00/2026-12-20T01:00:00+00:00');
  });

  it('prints one time when earliest and latest are the same instant', () => {
    expect(formatRange(['2026-12-20T00:00:00+09:00', '2026-12-20T00:00:00+09:00'])).toBe('2026-12-20T00:00:00+09:00');
  });

  it('keeps the first spelling when spellings of one instant tie', () => {
    expect(formatRange(['2026-12-20T09:00:00+09:00', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z'])).toBe('2026-12-20T09:00:00+09:00');
  });

  it('prints one time for one input', () => {
    expect(formatRange(['2026-12-20T00:00:00Z'])).toBe('2026-12-20T00:00:00+00:00');
  });
});
