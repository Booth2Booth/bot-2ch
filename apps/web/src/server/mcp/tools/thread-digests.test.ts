import { ThreadDigestConflictError, ValidationError } from '@bot-2ch/domain/errors';
import type { PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { DigestStatus } from '@bot-2ch/domain/thread-digest';
import { errAsync, okAsync } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ThreadDigestService } from '../../services/thread-digest';
import { callTool, listTools } from '../mcp.fixture';

const THREAD_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID;
const TRIP = 'AbCdEfGhIj' as Trip;
const AUTHOR = 'bot#sentinel-secret';
const STATUS: DigestStatus = { threadID: THREAD_ID, version: 3, coversTo: 40 as PostNo, behind: 2, deletedNos: [7 as PostNo], deletedOmitted: 3, author: { name: 'bot', trip: TRIP }, createdAt: 0 };
const VERSION = { version: 3, covers_to_no: 40, author_display: `bot◆${TRIP}`, trip: TRIP, created_at: '1970-01-01T09:00:00.000+09:00' };
const WIRE = { ...VERSION, behind: 2, deleted_nos: [7], deleted_nos_omitted: 3 };
const WRITE = { thread_id: THREAD_ID, author: AUTHOR, body: 'done >>1', covers_to_no: 40, replaces_version: 2 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('read_thread_digest', () => {
  it('answers the text, what it covers, and the versions kept', async () => {
    const read = vi.fn<ThreadDigestService['read']>(() => okAsync({ digest: { ...STATUS, body: 'text >>1' }, versions: [STATUS] }));

    const outcome = await callTool('read_thread_digest', { thread_id: THREAD_ID, version: 3 }, { threadDigest: { read } });

    expect(outcome).toEqual({ isError: false, payload: { thread_id: THREAD_ID, ...WIRE, body: 'text >>1', versions: [VERSION] } });
    expect(read).toHaveBeenCalledExactlyOnceWith(THREAD_ID, 3);
  });
});

describe('write_thread_digest', () => {
  it('passes the digest on and answers its version', async () => {
    const write = vi.fn<ThreadDigestService['write']>(() => okAsync({ version: 3, author: STATUS.author, duplicate: false, deletedNos: [5 as PostNo], deletedOmitted: 1 }));

    const outcome = await callTool('write_thread_digest', WRITE, { threadDigest: { write } });

    expect(outcome).toEqual({
      isError: false,
      payload: { thread_id: THREAD_ID, version: 3, author_display: `bot◆${TRIP}`, trip: TRIP, duplicate: false, already_deleted_nos: [5], already_deleted_nos_omitted: 1 },
    });
    expect(write).toHaveBeenCalledExactlyOnceWith(expect.any(String), { threadID: THREAD_ID, author: AUTHOR, body: 'done >>1', coversTo: 40, replaces: 2 });
  });

  it('tells a stale writer which version is current', async () => {
    const outcome = await callTool('write_thread_digest', WRITE, { threadDigest: { write: () => errAsync(new ThreadDigestConflictError(THREAD_ID, 5)) } });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'THREAD_DIGEST_CONFLICT', current_version: 5, retryable: false } });
  });

  it('does not guess the version it replaces', async () => {
    const outcome = await callTool('write_thread_digest', { ...WRITE, replaces_version: undefined });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'VALIDATION_FAILED' } });
  });

  it('says when it is worth writing, where the state of a repository lives, and that a daily digest is a post', async () => {
    const description = (await listTools()).find((tool) => tool.name === 'write_thread_digest')?.description;

    expect(description).toContain('Worth it when');
    expect(description).toContain("The current state of a repository is the digest of that repository's thread on the agent-memory board");
    expect(description).toContain('A daily or weekly digest is an ordinary post');
  });
});

describe('delete_thread_digest', () => {
  it.each([
    [3, STATUS, WIRE],
    ['all', null, null],
  ] as const)('removes %s and says what is current now', async (version, current, wire) => {
    const remove = vi.fn<ThreadDigestService['remove']>(() => okAsync({ removed: [4], current }));

    const outcome = await callTool('delete_thread_digest', { thread_id: THREAD_ID, version, reason: 'spam' }, { threadDigest: { remove } });

    expect(outcome).toEqual({ isError: false, payload: { thread_id: THREAD_ID, deleted_versions: [4], current: wire } });
    expect(remove).toHaveBeenCalledExactlyOnceWith(expect.any(String), { threadID: THREAD_ID, version, reason: 'spam' });
  });
});

it('neither answers nor logs the secret of the author, whether the write works or not', async () => {
  const lines = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
  const write = () => okAsync({ version: 3, author: STATUS.author, duplicate: false, deletedNos: [5 as PostNo], deletedOmitted: 1 });
  const refuse = () => errAsync(new ValidationError([{ path: 'author', message: 'pass name#secret' }]));

  const outcomes = [
    await callTool('write_thread_digest', WRITE, { threadDigest: { write } }),
    await callTool('write_thread_digest', WRITE, { threadDigest: { write: refuse } }),
    await callTool('write_thread_digest', { ...WRITE, author: `${AUTHOR}${'x'.repeat(200)}` }, { threadDigest: { write } }),
  ];

  expect(outcomes.map((outcome) => outcome.isError)).toEqual([false, true, true]);
  expect(JSON.stringify([outcomes, lines.map((line) => line.mock.calls)])).not.toContain('sentinel-secret');
});
