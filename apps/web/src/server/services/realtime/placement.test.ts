import type { ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { THREAD_ID, thread } from '../../domain.fixture';
import { MAX_PLACEMENTS, isMuted, place } from './placement';
import type { Placement } from './placement';

const OTHER_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;
const away = (move: number, threadID: ThreadID = THREAD_ID): Placement => ({ threadID, move, place: 'away', postCount: 3 });
const here = (move: number, threadID: ThreadID = THREAD_ID): Placement => ({ threadID, move, place: 'here' });
const numbered = (i: number): ThreadID => `01JFZ8Y3X5K7M9N0P1Q${String(i).padStart(7, '0')}` as ThreadID;

describe('place (the last move a board room saw of a thread)', () => {
  it.each<{ name: string; before: readonly Placement[]; next: Placement; after: readonly Placement[] }>([
    { name: 'the first move of a thread is kept', before: [], next: away(1), after: [away(1)] },
    { name: 'a later move replaces the earlier one', before: [away(1)], next: here(2), after: [here(2)] },
    { name: 'another thread is added', before: [away(3)], next: away(1, OTHER_ID), after: [away(3), away(1, OTHER_ID)] },
    { name: 'a replaced thread becomes the newest', before: [away(1), away(2, OTHER_ID)], next: here(3), after: [away(2, OTHER_ID), here(3)] },
  ])('$name', ({ before, next, after }) => {
    expect(place(before, next)).toEqual(after);
  });

  it.each<{ name: string; next: Placement }>([
    { name: 'the same move', next: away(2) },
    { name: 'an earlier move', next: here(1) },
  ])('$name returns the same reference', ({ next }) => {
    const known = [away(2)];
    expect(place(known, next)).toBe(known);
  });

  it('keeps MAX_PLACEMENTS threads and drops the oldest past that', () => {
    const full = Array.from({ length: MAX_PLACEMENTS - 1 }, (_, i) => away(1, numbered(i)));
    const atCap = place(full, away(2));

    expect(MAX_PLACEMENTS).toBe(500);
    expect(atCap).toEqual([...full, away(2)]);
    expect(place(atCap, away(3, OTHER_ID))).toEqual([...atCap.slice(1), away(3, OTHER_ID)]);
  });
});

describe('isMuted (an upsert that may predate the departure)', () => {
  // What a room stored before the departure carried its post count.
  const uncounted = [{ threadID: THREAD_ID, move: 1, place: 'away' }] as unknown as readonly Placement[];

  it.each<{ name: string; placements: readonly Placement[]; postCount: number; expected: boolean }>([
    { name: 'no placement', placements: [], postCount: 1, expected: false },
    { name: 'back here', placements: [here(2)], postCount: 1, expected: false },
    { name: 'another thread is away', placements: [away(1, OTHER_ID)], postCount: 1, expected: false },
    { name: 'away, fewer posts than it left with', placements: [away(1)], postCount: 2, expected: true },
    { name: 'away, the posts it left with', placements: [away(1)], postCount: 3, expected: true },
    { name: 'away, more posts than it left with', placements: [away(1)], postCount: 4, expected: false },
    { name: 'away since before the count was kept', placements: uncounted, postCount: 1000, expected: true },
  ])('$name → $expected', ({ placements, postCount, expected }) => {
    expect(isMuted(placements, { ...thread, postCount })).toBe(expected);
  });
});
