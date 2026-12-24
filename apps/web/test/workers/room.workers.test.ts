import type { Thread, ThreadID } from '@bot-2ch/domain/model';
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { RoomDO } from '../../src/realtime/room';
import { MAX_CLIENT_CONNECTIONS, ROOM_TAG_HEADER, withRoomTag } from '../../src/server/services/realtime/admission';
import type { BoardBatch } from '../../src/server/services/realtime/board-batch';
import { MAX_SOCKET_AGE_MS, SESSION_END_HEADER } from '../../src/server/services/realtime/session-end';
import { deadlineOf } from '../../src/server/services/realtime/socket-lease';

// The Room DO in workerd (design spec §2.3). The DO keeps no fields: "rebuilt after hibernation" is shown by
// seeding ctx.storage / the alarm and then sending the event, or by evicting the object.

const THREAD_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID;
const OTHER_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;
const thread = (id: ThreadID, postCount: number): Thread => ({
  id,
  board: 'news' as Thread['board'],
  title: 'スレ',
  createdAt: 1,
  lastPostedAt: postCount,
  postCount,
  state: { kind: 'open' },
});

let rooms = 0;
/** A fresh room per test: DO storage persists across tests in the same file. */
const room = (kind: 'thread' | 'board') => {
  rooms += 1;
  return env.ROOM.getByName(`${kind}:${rooms}`);
};

type Client = { readonly ws: WebSocket; readonly frames: () => readonly string[]; readonly closed: () => readonly [number, string] | undefined };

const settle = async (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

const upgradeAs = (tag?: string, sessionEnd = 'unbounded'): Record<string, string> => ({
  upgrade: 'websocket',
  [SESSION_END_HEADER]: sessionEnd,
  ...(tag === undefined ? {} : { [ROOM_TAG_HEADER]: tag }),
});

const open = async (stub: DurableObjectStub<RoomDO>, headers: HeadersInit = upgradeAs('ws:alice@example.com')): Promise<Client> => {
  const res = await stub.fetch('https://room.internal/', { headers });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  if (ws === null) throw new Error('no websocket');
  let frames: readonly string[] = [];
  ws.addEventListener('message', (event) => {
    frames = [...frames, String(event.data)];
  });
  let closed: readonly [number, string] | undefined;
  ws.addEventListener('close', (event) => {
    closed = [event.code, event.reason];
  });
  ws.accept();
  return { ws, frames: () => frames, closed: () => closed };
};

const storedLastNo = async (stub: DurableObjectStub<RoomDO>) => runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.get<number>('lastNo'));

describe('RoomDO: the thread room', () => {
  it('greets a socket with the stored lastNo (rebuilt from storage)', async () => {
    const stub = room('thread');
    await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.put('lastNo', 7));

    const client = await open(stub);
    await settle();

    expect(client.frames()).toEqual(['{"type":"posted","lastNo":7}']);
  });

  it('sends no hello before any post', async () => {
    const client = await open(room('thread'));
    client.ws.send('ping');
    await settle();

    expect(client.frames()).toEqual(['pong']);
  });

  it('broadcasts a newer lastNo to every socket and stores it', async () => {
    const stub = room('thread');
    const first = await open(stub);
    const second = await open(stub, upgradeAs('ws:bob@example.com'));

    await stub.notify({ kind: 'posted', lastNo: 3 });
    await settle();

    expect(first.frames()).toEqual(['{"type":"posted","lastNo":3}']);
    expect(second.frames()).toEqual(['{"type":"posted","lastNo":3}']);
    expect(await storedLastNo(stub)).toBe(3);
  });

  it('is idempotent: a duplicate or older notify sends nothing and keeps the max (retryable)', async () => {
    const stub = room('thread');
    const client = await open(stub);

    await stub.notify({ kind: 'posted', lastNo: 5 });
    await stub.notify({ kind: 'posted', lastNo: 5 });
    await stub.notify({ kind: 'posted', lastNo: 4 });
    await settle();

    expect(client.frames()).toEqual(['{"type":"posted","lastNo":5}']);
    expect(await storedLastNo(stub)).toBe(5);
  });

  it('relays a deletion to every socket and stores nothing (a retried one is relayed again)', async () => {
    const stub = room('thread');
    await stub.notify({ kind: 'posted', lastNo: 5 });
    const first = await open(stub);
    const second = await open(stub, upgradeAs('ws:bob@example.com'));

    await stub.notify({ kind: 'deleted', no: 2 });
    await stub.notify({ kind: 'deleted', no: 2 });
    await settle();

    expect(first.frames()).toEqual(['{"type":"posted","lastNo":5}', '{"type":"deleted","no":2}', '{"type":"deleted","no":2}']);
    expect(second.frames()).toEqual(['{"type":"posted","lastNo":5}', '{"type":"deleted","no":2}', '{"type":"deleted","no":2}']);
    expect(await storedLastNo(stub)).toBe(5);
  });

  it('closes a socket that sends anything but ping with 1008, relaying nothing', async () => {
    const stub = room('thread');
    const sender = await open(stub);
    const other = await open(stub, upgradeAs('ws:bob@example.com'));
    let closedWith: readonly [number, string] | undefined;
    sender.ws.addEventListener('close', (event) => {
      closedWith = [event.code, event.reason];
    });

    sender.ws.send('ping');
    sender.ws.send('{"type":"posted","lastNo":99}');
    await settle();

    expect(sender.frames()).toEqual(['pong']);
    expect(closedWith).toEqual([1008, 'unexpected frame']);
    expect(other.frames()).toEqual([]);
    expect(await storedLastNo(stub)).toBeUndefined();
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets().length)).toBe(1);
  });

  it('keeps a socket whose pings reach the handler (no auto-response)', async () => {
    const stub = room('thread');
    const client = await open(stub);
    await runInDurableObject(stub, async (instance: RoomDO, state) => {
      const [server] = state.getWebSockets();
      if (server !== undefined) await instance.webSocketMessage(server, 'ping');
    });
    await settle();

    expect(client.frames()).toEqual([]);
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets().length)).toBe(1);
  });

  it('forgets a socket the client closed', async () => {
    const stub = room('thread');
    const client = await open(stub);
    await open(stub, upgradeAs('ws:bob@example.com'));

    client.ws.close(1000, 'bye');
    await settle();

    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets().length)).toBe(1);
  });
});

describe('RoomDO: admission', () => {
  it('refuses a request that is not a WebSocket upgrade', async () => {
    const res = await room('thread').fetch('https://room.internal/');

    expect(res.status).toBe(426);
  });

  it(`caps one principal at ${MAX_CLIENT_CONNECTIONS} sockets per room with 429 and Retry-After`, async () => {
    const stub = room('thread');
    for (let i = 0; i < MAX_CLIENT_CONNECTIONS; i += 1) await open(stub, upgradeAs('ws:alice@example.com'));

    const refused = await stub.fetch('https://room.internal/', { headers: upgradeAs('ws:alice@example.com') });
    const otherPrincipal = await stub.fetch('https://room.internal/', { headers: upgradeAs('ws:bob@example.com') });

    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('30');
    expect(otherPrincipal.status).toBe(101);
  });

  it('counts requests without a room tag together in one shared bucket (never uncapped)', async () => {
    const stub = room('thread');
    for (let i = 0; i < MAX_CLIENT_CONNECTIONS; i += 1) await open(stub, upgradeAs());

    const refused = await stub.fetch('https://room.internal/', { headers: upgradeAs() });

    expect(refused.status).toBe(429);
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets('ws:unverified').length)).toBe(MAX_CLIENT_CONNECTIONS);
  });

  it('counts a principal whose key is over the 256-character tag limit by its hashed tag', async () => {
    const stub = room('thread');
    const tagged = await withRoomTag(new Request('https://room.internal/', { headers: upgradeAs() }), `ws:${'a'.repeat(300)}@example.com`);
    const tag = tagged.headers.get(ROOM_TAG_HEADER) ?? '';

    await open(stub, upgradeAs(tag));

    expect(tag).toMatch(/^ws:sha256:[0-9a-f]{64}$/);
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets(tag).length)).toBe(1);
  });

  it('counts a raw tag header over the limit in the shared bucket, since the service never sends one', async () => {
    const stub = room('thread');

    await open(stub, upgradeAs(`ws:${'a'.repeat(300)}`));

    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets('ws:unverified').length)).toBe(1);
  });
});

describe('RoomDO: the board room', () => {
  it('queues changes and sets one alarm instead of sending at once', async () => {
    const stub = room('board');
    const client = await open(stub);

    await stub.notify({ kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 2) } });
    await stub.notify({ kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 3) } });
    await stub.notify({ kind: 'board', change: { kind: 'deleted', threadID: OTHER_ID } });
    await settle();

    const stored = await runInDurableObject(stub, async (_instance: RoomDO, state) => ({ pending: await state.storage.get<BoardBatch>('pending'), alarm: await state.storage.getAlarm() }));
    expect(client.frames()).toEqual([]);
    expect(stored.pending).toEqual([
      { kind: 'upsert', thread: thread(THREAD_ID, 3) },
      { kind: 'deleted', threadID: OTHER_ID },
    ]);
    expect(stored.alarm).not.toBeNull();
  });

  it('sends the merged batch on the alarm and clears it', async () => {
    const stub = room('board');
    const client = await open(stub);
    await stub.notify({ kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 2) } });
    await stub.notify({ kind: 'board', change: { kind: 'deleted', threadID: OTHER_ID } });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await settle();

    expect(client.frames().map((frame) => JSON.parse(frame) as unknown)).toEqual([{ type: 'threads', upserted: [thread(THREAD_ID, 2)], deleted: [OTHER_ID] }]);
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.get('pending'))).toBeUndefined();
  });

  it('flushes a batch rebuilt from storage (after hibernation)', async () => {
    const stub = room('board');
    const client = await open(stub);
    await runInDurableObject(stub, async (_instance: RoomDO, state) => {
      await state.storage.put('pending', [{ kind: 'upsert', thread: thread(THREAD_ID, 9) }]);
      await state.storage.setAlarm(Date.now() + 60_000);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await settle();

    expect(client.frames().map((frame) => JSON.parse(frame) as unknown)).toEqual([{ type: 'threads', upserted: [thread(THREAD_ID, 9)], deleted: [] }]);
  });

  it('sends nothing on an alarm with nothing pending', async () => {
    const stub = room('board');
    const client = await open(stub);
    await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.setAlarm(Date.now() + 60_000));

    await runDurableObjectAlarm(stub);
    await settle();

    expect(client.frames()).toEqual([]);
  });

  it('never sends a deleted thread again: a late retried upsert after the flush is dropped', async () => {
    const stub = room('board');
    const client = await open(stub);
    await stub.notify({ kind: 'board', change: { kind: 'deleted', threadID: THREAD_ID } });
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await stub.notify({ kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 7) } });
    await runDurableObjectAlarm(stub);
    await settle();

    expect(client.frames().map((frame) => JSON.parse(frame) as unknown)).toEqual([{ type: 'threads', upserted: [], deleted: [THREAD_ID] }]);
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.get('deleted'))).toEqual([THREAD_ID]);
  });

  it('never brings back a thread that left: an upsert after departed is dropped, before and after the flush', async () => {
    const stub = room('board');
    const client = await open(stub);
    const upsert = { kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 7) } } as const;
    await stub.notify({ kind: 'board', change: { kind: 'departed', threadID: THREAD_ID, move: 1, postCount: 7 } });
    await stub.notify(upsert);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await stub.notify(upsert);
    await runDurableObjectAlarm(stub);
    await settle();

    expect(client.frames().map((frame) => JSON.parse(frame) as unknown)).toEqual([{ type: 'threads', upserted: [], deleted: [THREAD_ID] }]);
    expect(await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.get('placements'))).toEqual([{ threadID: THREAD_ID, move: 1, place: 'away', postCount: 7 }]);
  });

  it('shows a thread that came back at its next post when the arrival was lost', async () => {
    const stub = room('board');
    const client = await open(stub);
    await stub.notify({ kind: 'board', change: { kind: 'departed', threadID: THREAD_ID, move: 1, postCount: 7 } });
    await runDurableObjectAlarm(stub);

    await stub.notify({ kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 8) } });
    await runDurableObjectAlarm(stub);
    await settle();

    expect(client.frames().map((frame) => JSON.parse(frame) as unknown)).toEqual([
      { type: 'threads', upserted: [], deleted: [THREAD_ID] },
      { type: 'threads', upserted: [thread(THREAD_ID, 8)], deleted: [] },
    ]);
  });

  it('sends boardDeleted to every socket at once, without batching or storing it', async () => {
    const stub = room('board');
    const first = await open(stub);
    const second = await open(stub, upgradeAs('ws:bob@example.com'));

    await stub.notify({ kind: 'boardDeleted' });
    await settle();

    expect([first.frames(), second.frames()]).toEqual([['{"type":"boardDeleted"}'], ['{"type":"boardDeleted"}']]);
    const stored = await runInDurableObject(stub, async (_instance: RoomDO, state) => ({ pending: await state.storage.get('pending'), alarm: await state.storage.getAlarm() }));
    // The alarm left is the sockets' deadline, not a batch.
    expect(stored).toEqual({ pending: undefined, alarm: expect.any(Number) });
    expect(stored.alarm).toBeGreaterThan(Date.now() + MAX_SOCKET_AGE_MS / 2);
  });
});

describe('RoomDO: how long a socket lives', () => {
  const EXPIRED = [4001, 'session expired'];
  const change = { kind: 'board', change: { kind: 'upsert', thread: thread(THREAD_ID, 2) } } as const;
  const alarmOf = async (stub: DurableObjectStub<RoomDO>) => runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.getAlarm());
  const openSockets = async (stub: DurableObjectStub<RoomDO>) =>
    runInDurableObject(stub, async (_instance: RoomDO, state) => state.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN).length);
  /** Rewrites what the room stored with every socket of `tag`. */
  const store = async (stub: DurableObjectStub<RoomDO>, tag: string, attachment: unknown) =>
    runInDurableObject(stub, async (_instance: RoomDO, state) => {
      for (const ws of state.getWebSockets(tag)) ws.serializeAttachment(attachment);
    });

  it.each([
    { name: 'no session end', headers: { upgrade: 'websocket' } },
    { name: 'an unreadable session end', headers: upgradeAs('ws:a', 'soon') },
    { name: 'a session that is over', headers: upgradeAs('ws:a', '1000') },
  ])('refuses an upgrade with $name', async ({ headers }) => {
    const stub = room('thread');

    expect((await stub.fetch('https://room.internal/', { headers })).status).toBe(401);
    expect(await openSockets(stub)).toBe(0);
  });

  it('stores the earlier of the session end and one hour with the socket, and wakes for the first of them', async () => {
    const stub = room('thread');
    const end = Date.now() + 60_000;
    const before = Date.now();
    await open(stub, upgradeAs('ws:long', String(before + 10 * MAX_SOCKET_AGE_MS)));
    const after = Date.now();
    const longAlarm = await alarmOf(stub);
    await open(stub, upgradeAs('ws:short', String(end)));

    const stored = await runInDurableObject(stub, async (_instance: RoomDO, state) => ['ws:long', 'ws:short'].map((tag) => deadlineOf(state.getWebSockets(tag)[0]?.deserializeAttachment())));
    expect(stored[0]).toBeGreaterThanOrEqual(before + MAX_SOCKET_AGE_MS);
    expect(stored[0]).toBeLessThanOrEqual(after + MAX_SOCKET_AGE_MS);
    expect(stored[1]).toBe(end);
    expect([longAlarm, await alarmOf(stub)]).toEqual([stored[0], end]);
  });

  it.each([
    { kind: 'thread', call: { kind: 'posted', lastNo: 3 }, frame: '{"type":"posted","lastNo":3}' },
    { kind: 'thread', call: { kind: 'deleted', no: 2 }, frame: '{"type":"deleted","no":2}' },
    { kind: 'board', call: { kind: 'boardDeleted' }, frame: '{"type":"boardDeleted"}' },
  ] as const)('$call.kind: an expired socket is closed and hears nothing, a live one gets the signal', async ({ kind, call, frame }) => {
    const stub = room(kind);
    const expired = await open(stub, upgradeAs('ws:expired'));
    const live = await open(stub, upgradeAs('ws:live'));
    await store(stub, 'ws:expired', { deadline: Date.now() - 1 });

    await stub.notify(call);
    await settle();

    expect([expired.frames(), expired.closed()]).toEqual([[], EXPIRED]);
    expect([live.frames(), live.closed()]).toEqual([[frame], undefined]);
  });

  it('a board batch is not sent to a socket that expired while it waited', async () => {
    const stub = room('board');
    const expired = await open(stub, upgradeAs('ws:expired'));
    const live = await open(stub, upgradeAs('ws:live'));
    await stub.notify(change);
    await store(stub, 'ws:expired', { deadline: Date.now() - 1 });

    await runDurableObjectAlarm(stub);
    await settle();

    expect([expired.frames(), expired.closed()]).toEqual([[], EXPIRED]);
    expect(live.frames()).toHaveLength(1);
  });

  it('closes a socket accepted before deadlines were stored at the next signal', async () => {
    const stub = room('thread');
    const client = await open(stub);
    await store(stub, 'ws:alice@example.com', null);

    await stub.notify({ kind: 'posted', lastNo: 3 });
    await settle();

    expect([client.frames(), client.closed()]).toEqual([[], EXPIRED]);
  });

  it('closes an idle socket at its deadline by the alarm, and keeps the alarm for the next one', async () => {
    const stub = room('thread');
    const end = Date.now() + 60_000;
    const short = await open(stub, upgradeAs('ws:short'));
    const long = await open(stub, upgradeAs('ws:long', String(end)));
    await store(stub, 'ws:short', { deadline: Date.now() - 1 });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await settle();

    expect([short.closed(), long.closed()]).toEqual([EXPIRED, undefined]);
    expect(await alarmOf(stub)).toBe(end);
  });

  it('an early alarm closes nothing and is set again', async () => {
    const stub = room('thread');
    const end = Date.now() + 60_000;
    const client = await open(stub, upgradeAs('ws:a', String(end)));

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await settle();

    expect(client.closed()).toBeUndefined();
    expect(await alarmOf(stub)).toBe(end);
  });

  it('leaves no alarm behind once every socket is gone', async () => {
    const stub = room('thread');
    await open(stub, upgradeAs('ws:a'));
    await store(stub, 'ws:a', { deadline: Date.now() - 1 });

    await runDurableObjectAlarm(stub);
    await settle();

    expect([await openSockets(stub), await alarmOf(stub)]).toEqual([0, null]);
  });

  it("a board change does not wait for the sockets' alarm, and the deadline is kept after the flush", async () => {
    const stub = room('board');
    const end = Date.now() + 60_000;
    const client = await open(stub, upgradeAs('ws:a', String(end)));

    await stub.notify(change);
    expect(await alarmOf(stub)).toBeLessThanOrEqual(Date.now() + 1000);
    await runDurableObjectAlarm(stub);
    await settle();

    expect(client.frames()).toHaveLength(1);
    expect(await alarmOf(stub)).toBe(end);
  });

  it('a socket that joins does not delay a pending batch', async () => {
    const stub = room('board');
    await stub.notify(change);
    // Earlier than any time the joining socket could ask for.
    const soon = Date.now() + 700;
    await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.setAlarm(soon));

    await open(stub);

    expect(await alarmOf(stub)).toBe(soon);
  });

  it('a joining socket gives a pending batch its alarm back when the alarm was lost', async () => {
    const stub = room('board');
    await stub.notify(change);
    await runInDurableObject(stub, async (_instance: RoomDO, state) => state.storage.deleteAlarm());

    await open(stub);

    expect(await alarmOf(stub)).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('keeps the deadlines when the object is evicted with its sockets hibernating', async () => {
    const stub = room('thread');
    const expired = await open(stub, upgradeAs('ws:expired'));
    const live = await open(stub, upgradeAs('ws:live'));
    await store(stub, 'ws:expired', { deadline: Date.now() - 1 });
    await evictDurableObject(stub);

    await stub.notify({ kind: 'posted', lastNo: 3 });
    await settle();

    expect([expired.frames(), expired.closed()]).toEqual([[], EXPIRED]);
    expect([live.frames(), live.closed()]).toEqual([['{"type":"posted","lastNo":3}'], undefined]);
  });
});
