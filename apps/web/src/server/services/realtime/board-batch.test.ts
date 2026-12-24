import type { Thread, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { THREAD_ID, thread } from '../../domain.fixture';
import { BOARD_BATCH_MS, MAX_TOMBSTONES, changedThreadID, compareThreadVersion, fx, mergeChange, restoreBoardBatch, transition, batchAlarmMark } from './board-batch';
import type { BoardBatch, BoardBatchEffect, BoardBatchEvent, BoardBatchState, BoardChange, BoardNotice } from './board-batch';
import type { Placement } from './placement';

const OTHER_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;

const version = (postCount: number, id: ThreadID = THREAD_ID): Thread => ({ ...thread, id, postCount });
const upsert = (postCount: number, id: ThreadID = THREAD_ID): Extract<BoardChange, { kind: 'upsert' }> => ({ kind: 'upsert', thread: version(postCount, id) });
const deleted = (id: ThreadID = THREAD_ID): Extract<BoardChange, { kind: 'deleted' }> => ({ kind: 'deleted', threadID: id });
const departure = (id: ThreadID = THREAD_ID): BoardChange => ({ kind: 'departed', threadID: id });
const departed = (move: number, id: ThreadID = THREAD_ID, postCount = 3): BoardNotice => ({ kind: 'departed', threadID: id, move, postCount });
const arrived = (move: number, postCount: number, id: ThreadID = THREAD_ID): BoardNotice => ({ kind: 'arrived', thread: version(postCount, id), move });
const away = (move: number, id: ThreadID = THREAD_ID, postCount = 3): Placement => ({ threadID: id, move, place: 'away', postCount });
const here = (move: number, id: ThreadID = THREAD_ID): Placement => ({ threadID: id, move, place: 'here' });

const idle = (pending: BoardBatch, alarm: 'unset' | 'set', gone: readonly ThreadID[] = [], placements: readonly Placement[] = []): BoardBatchState => ({
  kind: 'idle',
  pending,
  alarm,
  deleted: gone,
  placements,
});
const queued = (pending: BoardBatch, alarm: 'unset' | 'set', gone: readonly ThreadID[] = [], placements: readonly Placement[] = []): BoardBatchState => ({
  kind: 'queued',
  pending,
  alarm,
  deleted: gone,
  placements,
});
const flushing = (batch: BoardBatch): BoardBatchState => ({ kind: 'flushing', batch });
const notify = (change: BoardNotice): BoardBatchEvent => ({ kind: 'notify', change });
const alarm: BoardBatchEvent = { kind: 'alarm' };
const boardDeleted: BoardBatchEvent = { kind: 'boardDeleted' };
const announcing: BoardBatchState = { kind: 'announcing' };

describe('changedThreadID', () => {
  it.each<{ change: BoardChange | BoardNotice; expected: ThreadID }>([
    { change: upsert(2, OTHER_ID), expected: OTHER_ID },
    { change: deleted(OTHER_ID), expected: OTHER_ID },
    { change: departure(OTHER_ID), expected: OTHER_ID },
    { change: departed(1, OTHER_ID), expected: OTHER_ID },
    { change: arrived(2, 2, OTHER_ID), expected: OTHER_ID },
  ])('$change.kind → its thread', ({ change, expected }) => {
    expect(changedThreadID(change)).toBe(expected);
  });
});

describe('mergeChange (keeps the newest change per thread)', () => {
  it.each<{ name: string; batch: BoardBatch; change: BoardChange; expected: BoardBatch }>([
    { name: 'adds a change for a new thread', batch: [], change: upsert(2), expected: [upsert(2)] },
    { name: 'keeps changes of other threads', batch: [upsert(2, OTHER_ID)], change: upsert(3), expected: [upsert(2, OTHER_ID), upsert(3)] },
    { name: 'a larger postCount replaces the row', batch: [upsert(2)], change: upsert(3), expected: [upsert(3)] },
    { name: 'a smaller postCount is dropped', batch: [upsert(3)], change: upsert(2), expected: [upsert(3)] },
    { name: 'a deletion replaces an upsert', batch: [upsert(3), upsert(1, OTHER_ID)], change: deleted(), expected: [deleted(), upsert(1, OTHER_ID)] },
    { name: 'an upsert never revives a deletion', batch: [deleted()], change: upsert(9), expected: [deleted()] },
    { name: 'a deletion of another thread is added', batch: [upsert(3)], change: deleted(OTHER_ID), expected: [upsert(3), deleted(OTHER_ID)] },
    { name: 'a departure replaces an upsert', batch: [upsert(3)], change: departure(), expected: [departure()] },
    { name: 'an upsert replaces a departure', batch: [departure()], change: upsert(1), expected: [upsert(1)] },
    { name: 'a deletion replaces a departure', batch: [departure()], change: deleted(), expected: [deleted()] },
  ])('$name', ({ batch, change, expected }) => {
    expect(mergeChange(batch, change)).toEqual(expected);
  });

  it.each<{ name: string; batch: BoardBatch; change: BoardChange }>([
    { name: 'the same upsert', batch: [upsert(3)], change: upsert(3) },
    { name: 'an older upsert', batch: [upsert(3)], change: upsert(2) },
    { name: 'the same deletion', batch: [deleted()], change: deleted() },
    { name: 'an upsert after a deletion', batch: [deleted()], change: upsert(4) },
    { name: 'a departure after a deletion', batch: [deleted()], change: departure() },
    { name: 'the same departure', batch: [departure()], change: departure() },
  ])('returns the same batch for $name (no change to store)', ({ batch, change }) => {
    expect(mergeChange(batch, change)).toBe(batch);
  });
});

describe('restoreBoardBatch (rebuilt from ctx.storage and the runtime alarm)', () => {
  it('starts idle with the stored batch and alarm', () => {
    expect(restoreBoardBatch([upsert(2)], 'set', [OTHER_ID], [away(1)])).toEqual(idle([upsert(2)], 'set', [OTHER_ID], [away(1)]));
  });

  it('starts empty when nothing is stored', () => {
    expect(restoreBoardBatch(undefined, 'unset', undefined, undefined)).toEqual(idle([], 'unset'));
  });

  it('reads no placements from a room that stored its batch before threads could move', () => {
    expect(restoreBoardBatch([upsert(2)], 'set', [OTHER_ID], undefined)).toEqual(idle([upsert(2)], 'set', [OTHER_ID]));
  });
});

describe('transition', () => {
  it.each<{ name: string; state: BoardBatchState; event: BoardBatchEvent; expected: BoardBatchState }>([
    { name: 'the first change queues and keeps the alarm unset', state: idle([], 'unset'), event: notify(upsert(2)), expected: queued([upsert(2)], 'unset') },
    { name: 'a change while the alarm is set queues it', state: idle([upsert(2)], 'set'), event: notify(upsert(2, OTHER_ID)), expected: queued([upsert(2), upsert(2, OTHER_ID)], 'set') },
    { name: 'a duplicate without an alarm re-arms it', state: idle([upsert(2)], 'unset'), event: notify(upsert(2)), expected: queued([upsert(2)], 'unset') },
    { name: 'the alarm flushes a pending batch', state: idle([upsert(2), deleted(OTHER_ID)], 'unset'), event: alarm, expected: flushing([upsert(2), deleted(OTHER_ID)]) },
    { name: 'queued ignores notify', state: queued([upsert(2)], 'set'), event: notify(upsert(3)), expected: queued([upsert(2)], 'set') },
    { name: 'queued ignores alarm', state: queued([upsert(2)], 'set'), event: alarm, expected: queued([upsert(2)], 'set') },
    { name: 'flushing ignores notify', state: flushing([upsert(2)]), event: notify(upsert(3)), expected: flushing([upsert(2)]) },
    { name: 'flushing ignores alarm', state: flushing([upsert(2)]), event: alarm, expected: flushing([upsert(2)]) },
    { name: 'a deletion queues and records a tombstone', state: idle([upsert(2)], 'set'), event: notify(deleted()), expected: queued([deleted()], 'set', [THREAD_ID]) },
    { name: 'boardDeleted announces at once, leaving the pending batch and its alarm alone', state: idle([upsert(2)], 'set', [OTHER_ID]), event: boardDeleted, expected: announcing },
    { name: 'boardDeleted with nothing pending still announces', state: idle([], 'unset'), event: boardDeleted, expected: announcing },
    { name: 'queued ignores boardDeleted', state: queued([upsert(2)], 'set'), event: boardDeleted, expected: queued([upsert(2)], 'set') },
    { name: 'flushing ignores boardDeleted', state: flushing([upsert(2)]), event: boardDeleted, expected: flushing([upsert(2)]) },
    { name: 'a deletion of a thread already in the batch replaces it', state: idle([], 'unset', [OTHER_ID]), event: notify(deleted()), expected: queued([deleted()], 'unset', [OTHER_ID, THREAD_ID]) },
  ])('$name', ({ state, event, expected }) => {
    expect(transition(state, event)).toEqual(expected);
  });

  it.each<{ name: string; state: BoardBatchState; event: BoardBatchEvent }>([
    { name: 'a duplicate notify while the alarm is set', state: idle([upsert(2)], 'set'), event: notify(upsert(2)) },
    { name: 'an older notify while the alarm is set', state: idle([upsert(3)], 'set'), event: notify(upsert(2)) },
    { name: 'an alarm with nothing pending', state: idle([], 'unset'), event: alarm },
    { name: 'queued, any event', state: queued([upsert(2)], 'set'), event: alarm },
    { name: 'flushing, any event', state: flushing([upsert(2)]), event: notify(upsert(9)) },
    { name: 'a late upsert of a deleted thread, after the flush', state: idle([], 'unset', [THREAD_ID]), event: notify(upsert(9)) },
    { name: 'the deletion again, after the flush', state: idle([], 'unset', [THREAD_ID]), event: notify(deleted()) },
    { name: 'announcing, a notify', state: announcing, event: notify(upsert(2)) },
    { name: 'announcing, an alarm', state: announcing, event: alarm },
    { name: 'announcing, boardDeleted again', state: announcing, event: boardDeleted },
  ])('returns the same state for $name (the driver runs no effects)', ({ state, event }) => {
    expect(transition(state, event)).toBe(state);
  });

  it('announces a retried boardDeleted again: the pages only pull the board once more (retryable)', () => {
    const rebuilt = restoreBoardBatch(undefined, 'unset', undefined, undefined);

    expect(fx(transition(rebuilt, boardDeleted))).toEqual(fx(transition(transition(rebuilt, boardDeleted), boardDeleted)));
  });

  it('is idempotent: the same notify on the state rebuilt after it changes nothing (retryable)', () => {
    const first = transition(idle([], 'unset'), notify(upsert(2)));
    const stored = first.kind === 'queued' ? first.pending : [];
    const rebuilt = restoreBoardBatch(stored, 'set', [], []);

    expect(transition(rebuilt, notify(upsert(2)))).toBe(rebuilt);
    expect(fx(rebuilt)).toEqual([]);
  });
});

describe('tombstones (specs/room.qnt deletedStaysDeleted)', () => {
  it('keeps only the newest MAX_TOMBSTONES deletions', () => {
    const many = Array.from({ length: MAX_TOMBSTONES }, (_, i) => `01JFZ8Y3X5K7M9N0P1Q${String(i).padStart(7, '0')}` as ThreadID);
    const next = transition(idle([], 'set', many), notify(deleted()));
    expect(next.kind === 'queued' ? next.deleted : []).toEqual([...many.slice(1), THREAD_ID]);
  });

  it('an upsert of another thread keeps the tombstones as they are', () => {
    const next = transition(idle([], 'set', [OTHER_ID]), notify(upsert(2)));
    expect(next).toEqual(queued([upsert(2)], 'set', [OTHER_ID]));
  });
});

describe('moves between boards (specs/room.qnt awayStaysAway, placedWhenQuiet)', () => {
  /** Each notice reaches a room rebuilt from what the one before it stored. */
  const deliver = (from: BoardBatchState, ...notices: readonly BoardNotice[]): BoardBatchState =>
    notices.reduce<BoardBatchState>((state, notice) => {
      const next = transition(state, notify(notice));
      return next.kind === 'queued' ? idle(next.pending, 'set', next.deleted, next.placements) : next;
    }, from);
  const empty = idle([], 'set');

  it.each<{ name: string; notices: readonly BoardNotice[]; expected: BoardBatchState }>([
    { name: 'departed(1) after a pending upsert leaves only the departure', notices: [upsert(2), departed(1)], expected: idle([departure()], 'set', [], [away(1)]) },
    { name: 'arrived(2) before departed(1): the late departure is ignored', notices: [arrived(2, 3), departed(1)], expected: idle([upsert(3)], 'set', [], [here(2)]) },
    { name: 'departed(1), arrived(2): the batch holds the upsert', notices: [departed(1), arrived(2, 3)], expected: idle([upsert(3)], 'set', [], [here(2)]) },
    {
      name: 'departed(1), an upsert that overtook the arrival, arrived(2) with the older row: the arrived row is held',
      notices: [departed(1), upsert(3), arrived(2, 3)],
      expected: idle([upsert(3)], 'set', [], [here(2)]),
    },
    { name: 'arrived over a pending newer upsert keeps the newer row', notices: [upsert(4), arrived(2, 3)], expected: idle([upsert(4)], 'set', [], [here(2)]) },
    {
      name: 'departed(1) with 3 posts, then an upsert with 4: the thread came back, though its arrival was lost',
      notices: [departed(1), upsert(4)],
      expected: idle([upsert(4)], 'set', [], [away(1)]),
    },
    {
      name: 'a lost arrival, then the next departure: the row goes again',
      notices: [departed(1), upsert(4), departed(3, THREAD_ID, 4), upsert(4)],
      expected: idle([departure()], 'set', [], [away(3, THREAD_ID, 4)]),
    },
    { name: 'a departure of another thread leaves the upsert', notices: [upsert(2), departed(1, OTHER_ID)], expected: idle([upsert(2), departure(OTHER_ID)], 'set', [], [away(1, OTHER_ID)]) },
    { name: 'a deletion reaches a thread that is away', notices: [departed(1), deleted()], expected: idle([deleted()], 'set', [THREAD_ID], [away(1)]) },
  ])('$name', ({ notices, expected }) => {
    expect(deliver(empty, ...notices)).toEqual(expected);
  });

  it('shows the older arrived row when the upsert was delivered before a late departure', () => {
    expect(deliver(empty, upsert(4), departed(1), arrived(2, 3))).toEqual(idle([upsert(3)], 'set', [], [here(2)]));
  });

  it.each<{ name: string; state: BoardBatchState; notice: BoardNotice }>([
    { name: 'an upsert of a thread that is away', state: idle([], 'set', [], [away(1)]), notice: upsert(2) },
    { name: 'an upsert with the posts of the departure', state: idle([], 'set', [], [away(1)]), notice: upsert(3) },
    { name: 'an upsert of a thread that is away, with no alarm', state: idle([], 'unset', [], [away(1)]), notice: upsert(2) },
    { name: 'a duplicate departed', state: idle([departure()], 'set', [], [away(1)]), notice: departed(1) },
    { name: 'a duplicate departed after the flush', state: idle([], 'unset', [], [away(1)]), notice: departed(1) },
    { name: 'a late departed after the arrival', state: idle([], 'unset', [], [here(2)]), notice: departed(1) },
    { name: 'a late arrived after the next departure', state: idle([], 'unset', [], [away(3)]), notice: arrived(2, 3) },
    { name: 'arrived after the thread was deleted', state: idle([], 'unset', [THREAD_ID], [away(1)]), notice: arrived(2, 3) },
    { name: 'departed after the thread was deleted', state: idle([], 'unset', [THREAD_ID]), notice: departed(1) },
  ])('ignores $name (same reference)', ({ state, notice }) => {
    expect(transition(state, notify(notice))).toBe(state);
  });

  it('stores a newer move even when the batch and its alarm stay as they are', () => {
    expect(transition(idle([upsert(3)], 'set'), notify(arrived(2, 3)))).toEqual(queued([upsert(3)], 'set', [], [here(2)]));
  });
});

describe('a notify retried after the room stopped part way through its effects', () => {
  type Storage = { readonly pending: BoardBatch; readonly alarm: 'unset' | 'set'; readonly deleted: readonly ThreadID[]; readonly placements: readonly Placement[] };

  const write = (storage: Storage, effect: BoardBatchEffect): Storage => {
    switch (effect.kind) {
      case 'storePending':
        return { ...storage, pending: effect.pending };
      case 'setAlarm':
        return { ...storage, alarm: 'set' };
      case 'storeDeleted':
        return { ...storage, deleted: effect.deleted };
      case 'storePlacements':
        return { ...storage, placements: effect.placements };
      case 'clearPending':
      case 'broadcast':
      case 'broadcastBoardDeleted':
        return storage;
    }
  };
  const effectsOf = (storage: Storage, notice: BoardNotice): readonly BoardBatchEffect[] =>
    fx(transition(restoreBoardBatch(storage.pending, storage.alarm, storage.deleted, storage.placements), notify(notice)));

  const fresh: Storage = { pending: [], alarm: 'unset', deleted: [], placements: [] };
  const notices: readonly { kind: string; before: Storage; notice: BoardNotice; after: Storage }[] = [
    { kind: 'deleted', before: fresh, notice: deleted(), after: { pending: [deleted()], alarm: 'set', deleted: [THREAD_ID], placements: [] } },
    { kind: 'departed', before: fresh, notice: departed(1), after: { pending: [departure()], alarm: 'set', deleted: [], placements: [away(1)] } },
    { kind: 'arrived', before: { ...fresh, placements: [away(1)] }, notice: arrived(2, 3), after: { pending: [upsert(3)], alarm: 'set', deleted: [], placements: [here(2)] } },
  ];
  const stops = ['storePending', 'setAlarm', 'storeDeleted', 'storePlacements'] as const;

  it.each(notices.flatMap((entry) => stops.map((stop) => ({ ...entry, stop }))))('$kind stopped after $stop ends with everything stored and the alarm set', ({ before, notice, after, stop }) => {
    const effects = effectsOf(before, notice);
    const stopped = effects.slice(0, effects.findIndex((effect) => effect.kind === stop) + 1).reduce(write, before);

    expect(effectsOf(stopped, notice).reduce(write, stopped)).toEqual(after);
  });
});

describe('compareThreadVersion (the one version order of the batch and the client cache)', () => {
  const at = (postCount: number, lastPostedAt: number, state: Thread['state'] = { kind: 'open' }): Thread => ({ ...thread, postCount, lastPostedAt, state });

  it.each<{ name: string; a: Thread; b: Thread; sign: number }>([
    { name: 'more posts is newer', a: at(3, 1), b: at(2, 9), sign: 1 },
    { name: 'fewer posts is older', a: at(2, 9), b: at(3, 1), sign: -1 },
    { name: 'same count, later post is newer', a: at(2, 5), b: at(2, 4), sign: 1 },
    { name: 'same count, earlier post is older', a: at(2, 4), b: at(2, 5), sign: -1 },
    { name: 'same post, full is newer than open', a: at(2, 4, { kind: 'full' }), b: at(2, 4), sign: 1 },
    { name: 'same post, archived is newer than full', a: at(2, 4, { kind: 'archived' }), b: at(2, 4, { kind: 'full' }), sign: 1 },
    { name: 'same post, deleted is newer than archived', a: at(2, 4, { kind: 'deleted', deletedAt: 1 }), b: at(2, 4, { kind: 'archived' }), sign: 1 },
    { name: 'same post, open is older than full', a: at(2, 4), b: at(2, 4, { kind: 'full' }), sign: -1 },
    { name: 'the same version', a: at(2, 4), b: at(2, 4), sign: 0 },
  ])('$name', ({ a, b, sign }) => {
    expect(Math.sign(compareThreadVersion(a, b))).toBe(sign);
  });

  it('lets a state change with the same post count replace the batched row', () => {
    const archived: BoardChange = { kind: 'upsert', thread: { ...version(3), state: { kind: 'archived' } } };
    expect(mergeChange([upsert(3)], archived)).toEqual([archived]);
  });
});

describe('fx', () => {
  it.each<{ name: string; state: BoardBatchState; expected: ReturnType<typeof fx> }>([
    { name: 'idle does nothing', state: idle([upsert(2)], 'set'), expected: [] },
    {
      name: 'queued without an alarm stores and sets the alarm',
      state: queued([upsert(2)], 'unset', [OTHER_ID], [away(1)]),
      expected: [
        { kind: 'storePending', pending: [upsert(2)] },
        { kind: 'setAlarm', delayMs: BOARD_BATCH_MS },
        { kind: 'storeDeleted', deleted: [OTHER_ID] },
        { kind: 'storePlacements', placements: [away(1)] },
      ],
    },
    {
      name: 'queued with an alarm only stores',
      state: queued([upsert(2)], 'set'),
      expected: [
        { kind: 'storePending', pending: [upsert(2)] },
        { kind: 'storeDeleted', deleted: [] },
        { kind: 'storePlacements', placements: [] },
      ],
    },
    {
      name: 'flushing clears the batch, then broadcasts it',
      state: flushing([upsert(2)]),
      expected: [{ kind: 'clearPending' }, { kind: 'broadcast', batch: [upsert(2)] }],
    },
    { name: 'announcing broadcasts boardDeleted and stores nothing', state: announcing, expected: [{ kind: 'broadcastBoardDeleted' }] },
  ])('$name', ({ state, expected }) => {
    expect(fx(state)).toEqual(expected);
  });

  it('batches about once a second (design spec 2.3)', () => {
    expect(BOARD_BATCH_MS).toBe(1000);
  });
});

describe('batchAlarmMark: whether the alarm already set is soon enough for the batch', () => {
  const now = 1_800_000_000_000;

  it.each<{ name: string; alarm: number | null; expected: ReturnType<typeof batchAlarmMark> }>([
    { name: 'no alarm', alarm: null, expected: 'unset' },
    { name: 'an alarm within the batch interval', alarm: now + 1, expected: 'set' },
    { name: 'an alarm exactly one interval away', alarm: now + BOARD_BATCH_MS, expected: 'set' },
    { name: "an alarm for a socket's later deadline", alarm: now + BOARD_BATCH_MS + 1, expected: 'unset' },
    { name: 'an overdue alarm (the runtime still runs it)', alarm: now - 1, expected: 'set' },
  ])('$name → $expected', ({ alarm, expected }) => {
    expect(batchAlarmMark(alarm, now)).toBe(expected);
  });
});
