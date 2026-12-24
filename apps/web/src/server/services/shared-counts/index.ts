import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { windowMs } from '@bot-2ch/domain/hot';
import type { HotCandidate, HotWindow } from '@bot-2ch/domain/hot';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { okAsync, Result } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import { z } from 'zod';
import type { BoardThreads, CountRepository, SharedAnswers } from '../../repositories/ports';

// One count answers every caller of a minute (docs/superpowers/plans/2026-12-24-d1-costs.md). Ids and numbers only:
// the caller reads titles and the live state from D1, so a deleted thread never comes back from here.

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

const SHARED_FOR_SECONDS = 60;
export const SHARED_FOR_MS = SHARED_FOR_SECONDS * 1000;

/** `until`: the clock before the count was read; the count holds nothing later. */
export type Counted<T> = { readonly until: EpochMillis; readonly counts: T };

export interface SharedCounts {
  /** The live posts per thread of the window ending at `until`, at most a minute old. */
  postsPerThread(window: HotWindow): Storage<Counted<readonly HotCandidate[]>>;
  /** The same for the window a cursor fixed: another caller's count when it ends there, else a count of its own that is not kept. */
  postsPerThreadUntil(window: HotWindow, until: EpochMillis): Storage<Counted<readonly HotCandidate[]>>;
  threadsPerBoard(): Storage<readonly BoardThreads[]>;
}

export type SharedCountsDeps = {
  readonly counts: CountRepository;
  readonly answers: SharedAnswers;
  readonly now: () => EpochMillis;
  /** ctx.waitUntil: the answer is kept after the response. */
  readonly defer: (promise: Promise<unknown>) => void;
};

type Question<T> = { readonly key: string; readonly stored: z.ZodType<Counted<T>>; readonly count: (until: EpochMillis) => Storage<T> };

const postsStored = z.object({ until: z.number(), counts: z.array(z.object({ id: z.string(), count: z.number(), lastPostedAt: z.number() })) });
const threadsStored = z.object({ until: z.number(), counts: z.array(z.object({ slug: z.string(), threads: z.number() })) });

const postsQuestion = ({ counts }: SharedCountsDeps, window: HotWindow): Question<readonly HotCandidate[]> => ({
  key: `posts-${window}`,
  stored: postsStored,
  count: (until) => counts.postsPerThread(until - windowMs(window), until),
});

const parseJSON = Result.fromThrowable(
  (text: string): unknown => JSON.parse(text),
  () => undefined,
);

/** Anything but an answer of this shape is a miss: another version of the Worker may have stored it. */
const decode = <T>({ stored }: Question<T>, text: string): Counted<T> | undefined => stored.safeParse(parseJSON(text).unwrapOr(undefined)).data;

/** A count from a clock ahead of ours is a miss: its cursor would end after now. */
const isShared = (until: EpochMillis, now: EpochMillis): boolean => until <= now && now - until < SHARED_FOR_MS;

const logCause =
  (label: string) =>
  (error: StorageUnavailableError): void =>
    console.error(`[shared-counts] ${label}`, error.cause);

const peek = <T>({ answers, now }: SharedCountsDeps, question: Question<T>): Storage<Counted<T> | undefined> =>
  answers
    .get(question.key)
    .orTee(logCause('read failed'))
    .orElse(() => okAsync(null))
    .map((text) => {
      const answer = text === null ? undefined : decode(question, text);
      return answer !== undefined && isShared(answer.until, now()) ? answer : undefined;
    });

const countAndShare = <T>({ answers, now, defer }: SharedCountsDeps, question: Question<T>): Storage<Counted<T>> => {
  const until = now();
  return question
    .count(until)
    .map((counts) => ({ until, counts }))
    .andTee((answer) => defer(answers.put(question.key, JSON.stringify(answer), SHARED_FOR_SECONDS).match(() => undefined, logCause('write failed'))));
};

const ask = <T>(deps: SharedCountsDeps, question: Question<T>): Storage<Counted<T>> =>
  peek(deps, question).andThen((answer) => (answer === undefined ? countAndShare(deps, question) : okAsync(answer)));

export const createSharedCounts = (deps: SharedCountsDeps): SharedCounts => ({
  postsPerThread: (window) => ask(deps, postsQuestion(deps, window)),
  postsPerThreadUntil: (window, until) => {
    const question = postsQuestion(deps, window);
    return peek(deps, question).andThen((answer) => (answer?.until === until ? okAsync(answer) : question.count(until).map((counts) => ({ until, counts }))));
  },
  threadsPerBoard: () => ask(deps, { key: 'threads', stored: threadsStored, count: () => deps.counts.threadsPerBoard() }).map(({ counts }) => counts),
});
