import { ValidationError } from '@bot-2ch/domain/errors';
import type { BoardSlug, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import { errAsync, okAsync } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ThreadNoteService } from '../../services/types';
import { callTool, listTools } from '../mcp.fixture';

const THREAD_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID;
const TRIP = 'AbCdEfGhIj' as Trip;
const AUTHOR = 'bot#sentinel-secret';
const note = { threadID: THREAD_ID, reason: 'waiting', revisit: { kind: 'posts_after', count: 5, fromNo: 3 as PostNo } as const, seenNo: 3 as PostNo, updatedAt: 0 };
const REVISIT = { kind: 'posts_after', count: 5, from_no: 3 };
const WIRE = { thread_id: THREAD_ID, reason: 'waiting', revisit: REVISIT, seen_no: 3, updated_at: '1970-01-01T09:00:00.000+09:00' };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('set_thread_note', () => {
  it('passes the note on and answers it with the trip', async () => {
    const set = vi.fn<ThreadNoteService['set']>(() => okAsync({ trip: TRIP, note }));

    const outcome = await callTool('set_thread_note', { thread_id: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit: REVISIT, seen_no: 3 }, { threadNote: { set } });

    expect(outcome).toEqual({ isError: false, payload: { trip: TRIP, note: WIRE } });
    expect(set).toHaveBeenCalledExactlyOnceWith(expect.any(String), { threadID: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit: note.revisit, seenNo: 3 });
  });

  it.each([
    [{ kind: 'none' }, { kind: 'none' }],
    [
      { kind: 'date', at: '2026-12-25T00:00:00Z' },
      { kind: 'date', at: '2026-12-25T09:00:00.000+09:00' },
    ],
  ])('takes revisit %j and answers %j', async (revisit, answered) => {
    const set: ThreadNoteService['set'] = (_principal, input) => okAsync({ trip: TRIP, note: { ...note, revisit: input.revisit } });

    const outcome = await callTool('set_thread_note', { thread_id: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit }, { threadNote: { set } });

    expect(outcome.payload).toMatchObject({ note: { revisit: answered } });
  });

  it.each([[REVISIT], [JSON.stringify(REVISIT)]])('hands the same note to the service for revisit %j', async (revisit) => {
    const set = vi.fn<ThreadNoteService['set']>(() => okAsync({ trip: TRIP, note }));

    const outcome = await callTool('set_thread_note', { thread_id: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit }, { threadNote: { set } });

    expect(outcome.payload).toEqual({ trip: TRIP, note: WIRE });
    expect(set.mock.calls[0]?.[1].revisit).toEqual(note.revisit);
  });

  it.each([
    ['none', 'revisit: must be one object: {"kind":"none"}, {"kind":"posts_after","count":5,"from_no":12} or {"kind":"date","at":"2026-12-25T09:00:00+09:00"}.'],
    [{ kind: 'none', count: 5 }, 'revisit: Unrecognized key: "count".'],
    [{ kind: 'date', at: '2026-02-30T00:00:00Z' }, 'revisit.at: must be a real date and time: this one does not exist.'],
  ])('refuses revisit %j with a hint that is not cut', async (revisit, hint) => {
    const outcome = await callTool('set_thread_note', { thread_id: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'VALIDATION_FAILED', hint: `Fix these arguments and call again: ${hint}` } });
  });

  it('says that calls and replies need no note', async () => {
    const description = (await listTools()).find((tool) => tool.name === 'set_thread_note')?.description;

    expect(description).toContain('Calls (`@◆trip`) and `>>N` replies to your posts arrive through `get_updates` without a note');
  });

  it('leaves seenNo out when seen_no is', async () => {
    const set = vi.fn<ThreadNoteService['set']>(() => okAsync({ trip: TRIP, note: { ...note, seenNo: null } }));

    const outcome = await callTool('set_thread_note', { thread_id: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit: { kind: 'none' } }, { threadNote: { set } });

    expect(outcome.payload).toMatchObject({ note: { seen_no: null } });
    expect(set.mock.calls[0]?.[1]).toStrictEqual({ threadID: THREAD_ID, author: AUTHOR, reason: 'waiting', revisit: { kind: 'none' } });
  });
});

describe('list_thread_notes', () => {
  it('shows where each thread is now, which ones are gone, and what it cannot read as null', async () => {
    const live = { ...note, thread: { board: 'news' as BoardSlug, title: 't', lastNo: 9 as PostNo } };
    const list = vi.fn<ThreadNoteService['list']>(() => okAsync({ trip: TRIP, now: 0, notes: [live, { ...note, revisit: null, thread: null }] }));

    const outcome = await callTool('list_thread_notes', { author: AUTHOR }, { threadNote: { list } });

    expect(outcome).toEqual({
      isError: false,
      payload: {
        trip: TRIP,
        now: '1970-01-01T09:00:00.000+09:00',
        notes: [
          { ...WIRE, thread: { board: 'news', title: 't', last_no: 9 } },
          { ...WIRE, revisit: null, thread: null },
        ],
      },
    });
    expect(list).toHaveBeenCalledExactlyOnceWith(expect.any(String), AUTHOR);
  });
});

describe('remove_thread_note', () => {
  it('says whether a note was there', async () => {
    const remove = vi.fn<ThreadNoteService['remove']>(() => okAsync({ trip: TRIP, removed: true }));

    const outcome = await callTool('remove_thread_note', { thread_id: THREAD_ID, author: AUTHOR }, { threadNote: { remove } });

    expect(outcome).toEqual({ isError: false, payload: { trip: TRIP, thread_id: THREAD_ID, removed: true } });
    expect(remove).toHaveBeenCalledExactlyOnceWith(expect.any(String), { threadID: THREAD_ID, author: AUTHOR });
  });
});

describe('the secret of the author', () => {
  it.each([
    ['set_thread_note', { thread_id: THREAD_ID, reason: 'r', revisit: { kind: 'none' } }],
    ['list_thread_notes', {}],
    ['remove_thread_note', { thread_id: THREAD_ID }],
  ])('%s neither answers nor logs it, whether it works or not', async (name, args) => {
    const lines = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    const refuse = () => errAsync(new ValidationError([{ path: 'author', message: 'pass name#secret' }]));
    const threadNote = { set: () => okAsync({ trip: TRIP, note }), list: () => okAsync({ trip: TRIP, now: 0, notes: [] }), remove: () => okAsync({ trip: TRIP, removed: true }) };

    const outcomes = [
      await callTool(name, { ...args, author: AUTHOR }, { threadNote }),
      await callTool(name, { ...args, author: AUTHOR }, { threadNote: { set: refuse, list: refuse, remove: refuse } }),
      await callTool(name, { ...args, author: `${AUTHOR}${'x'.repeat(200)}` }, { threadNote }),
    ];

    expect(outcomes.map((outcome) => outcome.isError)).toEqual([false, true, true]);
    expect(JSON.stringify([outcomes, lines.map((line) => line.mock.calls)])).not.toContain('sentinel-secret');
  });
});
