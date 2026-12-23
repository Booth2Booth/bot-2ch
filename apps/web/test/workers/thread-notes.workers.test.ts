import { env } from 'cloudflare:workers';
import type { PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { ThreadNote } from '@bot-2ch/domain/thread-note';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { ok, okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import type { ThreadNoteRepository } from '../../src/server/repositories/ports';
import { createThreadNoteRepository } from '../../src/server/repositories/thread-notes';
import { makeWriteServices } from '../../src/server/write-services';
import { NOW, OTHER_THREAD, resetDB, seedBoard, seedThread, SLUG, THREAD } from './seed';

const MINE = 'AbCdEfGhIj' as Trip;
const YOURS = 'KlMnOpQrSt' as Trip;
const THIRD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC' as ThreadID;
const note = (fields: Partial<ThreadNote> = {}): ThreadNote => ({ threadID: THREAD, reason: 'r', revisit: { kind: 'none' }, seenNo: null, updatedAt: NOW, ...fields });
const live = (lastNo = 0) => ({ board: SLUG, title: 't', lastNo: lastNo as PostNo });

let notes: ThreadNoteRepository;

beforeEach(async () => {
  notes = createThreadNoteRepository(await resetDB());
  await seedBoard();
  await seedThread(THREAD, { postCount: 4 });
  await seedThread(OTHER_THREAD);
  await seedThread(THIRD);
});

describe('thread note repository', () => {
  it('reads back what it stored, the latest first, with where the thread is now', async () => {
    const first = note({ revisit: { kind: 'posts_after', count: 2, fromNo: 4 as PostNo }, seenNo: 2 as PostNo });
    const second = note({ threadID: OTHER_THREAD, updatedAt: NOW + 1 });
    await notes.put(MINE, first, 100);
    await notes.put(MINE, second, 100);

    expect(await notes.listOf(MINE)).toEqual(
      ok([
        { ...second, thread: live() },
        { ...first, thread: live(4) },
      ]),
    );
  });

  it('still lists every note when one holds a revisit it cannot read', async () => {
    await notes.put(MINE, note(), 100);
    await notes.put(MINE, note({ threadID: OTHER_THREAD, updatedAt: NOW + 1 }), 100);
    await env.DB.prepare("UPDATE thread_notes SET revisit = 'mention,new_post' WHERE thread_id = ?1").bind(OTHER_THREAD).run();

    expect((await notes.listOf(MINE)).map((rows) => rows.map((row) => [row.threadID, row.revisit]))).toEqual(
      ok([
        [OTHER_THREAD, null],
        [THREAD, { kind: 'none' }],
      ]),
    );
  });

  it('replaces the whole note of the same thread', async () => {
    await notes.put(MINE, note({ revisit: { kind: 'date', at: NOW }, seenNo: 2 as PostNo }), 100);
    const next = note({ reason: 'done', updatedAt: NOW + 5 });

    expect(await notes.put(MINE, next, 100)).toEqual(ok('stored'));
    expect(await notes.listOf(MINE)).toEqual(ok([{ ...next, thread: live(4) }]));
  });

  it('keeps the notes of each trip apart', async () => {
    await notes.put(MINE, note({ reason: 'mine' }), 100);
    await notes.put(YOURS, note({ reason: 'yours' }), 100);

    expect(await notes.remove(YOURS, THREAD)).toEqual(ok(true));
    expect(await notes.listOf(YOURS)).toEqual(ok([]));
    expect((await notes.listOf(MINE)).map((rows) => rows.map((row) => row.reason))).toEqual(ok(['mine']));
  });

  it('refuses one more than the cap, and still replaces one that is there', async () => {
    await notes.put(MINE, note(), 1);

    expect(await notes.put(MINE, note({ threadID: OTHER_THREAD }), 1)).toEqual(ok('full'));
    expect(await notes.put(MINE, note({ reason: 'again' }), 1)).toEqual(ok('stored'));
    expect(await notes.put(YOURS, note(), 1)).toEqual(ok('stored'));
  });

  it('does not pass the cap when writes arrive together', async () => {
    const outcomes = await Promise.all([THREAD, OTHER_THREAD, THIRD].map((threadID) => notes.put(MINE, note({ threadID }), 2)));

    expect(outcomes.map((outcome) => outcome._unsafeUnwrap()).toSorted()).toEqual(['full', 'stored', 'stored']);
  });

  it('keeps the note of a deleted thread or board, without its title, so that it can be removed', async () => {
    await notes.put(MINE, note(), 100);
    await env.DB.prepare('UPDATE threads SET deleted_at = 1 WHERE id = ?1').bind(THREAD).run();
    expect(await notes.listOf(MINE)).toEqual(ok([{ ...note(), thread: null }]));

    await env.DB.batch([env.DB.prepare('UPDATE threads SET deleted_at = NULL'), env.DB.prepare('UPDATE boards SET deleted_at = 1')]);
    expect(await notes.listOf(MINE)).toEqual(ok([{ ...note(), thread: null }]));

    expect(await notes.remove(MINE, THREAD)).toEqual(ok(true));
    expect(await notes.remove(MINE, THREAD)).toEqual(ok(false));
  });
});

describe('set_thread_note through /mcp on local D1', () => {
  const realtime = { notify: () => okAsync(undefined), connect: () => okAsync(new Response(null)) };
  const bindings = {
    ...env,
    ENVIRONMENT: 'development',
    TRIP_PEPPER: 'test-pepper',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    READ_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Env;
  const app = createApp((b, ctx) => ({ ...makeWriteServices(b, ctx, realtime), realtime }), {
    verifyAccessToken: () => okAsync({ email: 'alice@example.com' }),
    print: () => undefined,
    renderPage: () => new Response('page'),
  });
  const setNote = async (revisit: unknown) => {
    const ctx = createExecutionContext();
    const params = { name: 'set_thread_note', arguments: { thread_id: THREAD, author: 'bot#sentinel-secret', reason: 'r', revisit } };
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const res = await app.request('/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }) }, bindings, ctx);
    await res.text();
    await waitOnExecutionContext(ctx);
    return env.DB.prepare('SELECT thread_id, reason, revisit, seen_no FROM thread_notes').all();
  };

  it.each([
    [{ kind: 'none' }, '{"kind":"none"}'],
    [{ kind: 'posts_after', count: 5, from_no: 4 }, '{"kind":"posts_after","count":5,"fromNo":4}'],
    [{ kind: 'date', at: '2026-12-25T00:00:00Z' }, `{"kind":"date","at":${Date.UTC(2026, 11, 25)}}`],
  ])('stores the same row for %j and for a string holding it', async (revisit, stored) => {
    const row = { thread_id: THREAD, reason: 'r', revisit: stored, seen_no: null };

    expect((await setNote(revisit)).results).toEqual([row]);
    await env.DB.prepare('DELETE FROM thread_notes').run();
    expect((await setNote(JSON.stringify(revisit))).results).toEqual([row]);
  });
});
