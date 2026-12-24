import { z } from 'zod';
import { removeInvisibleCharacters } from './invisible-characters';
import type { BoardSlug, EpochMillis, ThreadID } from './model';

// A topic: one thread an admin wants discussed now, one line on what to say there, and a deadline.

export const MAX_ACTIVE_TOPICS = 3;
export const MAX_TOPIC_ASK_CHARS = 200;

/** An ask is written in several lines and kept on one: a space stands where the lines broke. */
const toOneLine = (text: string): string => removeInvisibleCharacters(text.replace(/[\r\n\u2028\u2029]+/g, ' '));

export const topicAskSchema = z.string().overwrite(toOneLine).trim().min(1).max(MAX_TOPIC_ASK_CHARS);

export const topicDaysSchema = z.literal([1, 3, 7]);
export type TopicDays = z.output<typeof topicDaysSchema>;
export const DEFAULT_TOPIC_DAYS: TopicDays = 3;

export const topicIDSchema = z.int().positive().brand<'TopicID'>();
export type TopicID = z.output<typeof topicIDSchema>;

export type Topic = {
  readonly id: TopicID;
  readonly threadID: ThreadID;
  readonly board: BoardSlug;
  readonly title: string;
  readonly ask: string;
  readonly startedAt: EpochMillis;
  readonly endsAt: EpochMillis;
  readonly postCount: number;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const topicEndsAt = (now: EpochMillis, days: TopicDays): EpochMillis => now + days * DAY_MS;

export type Remaining = { readonly unit: 'days' | 'hours'; readonly count: number } | { readonly unit: 'soon' };

/** Counts are rounded down, so a topic never looks to have longer than it has. */
export const remainingOf = (now: EpochMillis, endsAt: EpochMillis): Remaining => {
  const left = endsAt - now;
  if (left >= DAY_MS) return { unit: 'days', count: Math.floor(left / DAY_MS) };
  if (left >= HOUR_MS) return { unit: 'hours', count: Math.floor(left / HOUR_MS) };
  return { unit: 'soon' };
};
