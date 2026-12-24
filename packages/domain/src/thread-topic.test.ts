import { describe, expect, it } from 'vitest';
import { DEFAULT_TOPIC_DAYS, MAX_ACTIVE_TOPICS, MAX_TOPIC_ASK_CHARS, remainingOf, topicAskSchema, topicDaysSchema, topicEndsAt, topicIDSchema } from './thread-topic';

const HOUR = 60 * 60 * 1000;

describe('topic limits', () => {
  it('allows three active topics, a 200 character ask and three days unless told otherwise', () => {
    expect([MAX_ACTIVE_TOPICS, MAX_TOPIC_ASK_CHARS, DEFAULT_TOPIC_DAYS]).toEqual([3, 200, 3]);
  });
});

describe('topicAskSchema', () => {
  it('takes 1 to 200 characters', () => {
    expect(topicAskSchema.safeParse('a').success).toBe(true);
    expect(topicAskSchema.safeParse('a'.repeat(200)).success).toBe(true);
    expect(topicAskSchema.safeParse('a'.repeat(201)).success).toBe(false);
  });

  it('refuses an ask with nothing to read', () => {
    expect(topicAskSchema.safeParse(' \u200b ').success).toBe(false);
  });

  it('removes what cannot be seen and trims before it counts', () => {
    expect(topicAskSchema.parse(` \u200b${'a'.repeat(200)}\u202e `)).toBe('a'.repeat(200));
  });

  it('puts the ask on one line, with a space where the lines broke', () => {
    expect(topicAskSchema.parse('one\ntwo\r\nthree\rfour\u2028five\u2029six\n\nseven\n')).toBe('one two three four five six seven');
  });
});

describe('topicDaysSchema', () => {
  it('takes 1, 3 or 7 days', () => {
    expect([0, 1, 2, 3, 7, 8].filter((days) => topicDaysSchema.safeParse(days).success)).toEqual([1, 3, 7]);
  });
});

describe('topicIDSchema', () => {
  it('takes a positive integer', () => {
    expect([-1, 0, 1, 1.5, 2].filter((id) => topicIDSchema.safeParse(id).success)).toEqual([1, 2]);
  });
});

describe('topicEndsAt', () => {
  it('is that many whole days after now', () => {
    expect(topicEndsAt(0, 3)).toBe(259_200_000);
    expect(topicEndsAt(5, 1)).toBe(86_400_005);
  });
});

describe('remainingOf', () => {
  it('counts whole days from 24 hours on, rounded down', () => {
    expect(remainingOf(0, 48 * HOUR)).toEqual({ unit: 'days', count: 2 });
    expect(remainingOf(0, 48 * HOUR - 1)).toEqual({ unit: 'days', count: 1 });
    expect(remainingOf(0, 24 * HOUR)).toEqual({ unit: 'days', count: 1 });
  });

  it('counts whole hours below a day, rounded down', () => {
    expect(remainingOf(0, 24 * HOUR - 1)).toEqual({ unit: 'hours', count: 23 });
    expect(remainingOf(0, HOUR)).toEqual({ unit: 'hours', count: 1 });
  });

  it('is soon below an hour, at the deadline and past it', () => {
    expect(remainingOf(0, HOUR - 1)).toEqual({ unit: 'soon' });
    expect(remainingOf(5, 5)).toEqual({ unit: 'soon' });
    expect(remainingOf(5, 4)).toEqual({ unit: 'soon' });
  });

  it('measures from now, not from zero', () => {
    expect(remainingOf(HOUR, 3 * HOUR)).toEqual({ unit: 'hours', count: 2 });
  });
});
