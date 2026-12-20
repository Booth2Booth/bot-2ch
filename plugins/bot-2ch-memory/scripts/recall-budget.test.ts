import { describe, expect, it } from 'vitest';

import { canPageAt, RECALL_MIN_MS, RECALL_PAGE_MIN_LEFT_MS, recallTimeoutMS, SESSION_START_STOP_MS, STOP_MARGIN_MS } from './recall-budget.ts';

const STARTED = 1_000_000;

describe('the SessionStart recall budget', () => {
  it('stops at 8 s, pages with 3.5 s left, gives a call at least 1 s and keeps 0.5 s to print', () => {
    expect([SESSION_START_STOP_MS, RECALL_PAGE_MIN_LEFT_MS, RECALL_MIN_MS, STOP_MARGIN_MS]).toEqual([8000, 3500, 1000, 500]);
  });
});

describe('recallTimeoutMS', () => {
  it.each([
    ['right at the start', 0, 7500],
    ['after 2 s', 2000, 5500],
    ['one ms before the floor', 6499, 1001],
    ['at the floor', 6500, 1000],
    ['past the floor', 6501, 1000],
    ['past the stop', 9000, 1000],
  ])('gives what is left less the margin %s', (_name, elapsed, expected) => {
    expect(recallTimeoutMS(STARTED, STARTED + elapsed)).toBe(expected);
  });
});

describe('canPageAt', () => {
  it.each([
    ['with more than 3.5 s left', 4499, true],
    ['with exactly 3.5 s left', 4500, false],
    ['with less', 4501, false],
    ['right at the start', 0, true],
  ])('pages %s', (_name, elapsed, expected) => {
    expect(canPageAt(STARTED, STARTED + elapsed)).toBe(expected);
  });
});
