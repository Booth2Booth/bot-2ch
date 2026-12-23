import { retryable } from 'cloudflare:durable-objects';
import type { ThreadID } from '@bot-2ch/domain/model';
import { DurableObject } from 'cloudflare:workers';
import { classifyFrame, fx as roomFx, restoreRoom, transition as roomTransition } from '@bot-2ch/domain/room';
import type { RoomEffect, RoomEvent } from '@bot-2ch/domain/room';
import { ADMISSION_RETRY_AFTER_MS, admit, ROOM_TAG_HEADER, roomTag } from '../server/services/realtime/admission';
import { batchAlarmMark, fx as batchFx, restoreBoardBatch, transition as batchTransition } from '../server/services/realtime/board-batch';
import type { BoardBatch, BoardBatchEffect, BoardBatchEvent } from '../server/services/realtime/board-batch';
import { isWebSocketUpgrade } from '../server/services/realtime/origin';
import type { Placement } from '../server/services/realtime/placement';
import type { RoomCall } from '../server/services/realtime/route-signal';
import { admitUntil, SESSION_END_HEADER } from '../server/services/realtime/session-end';
import { deadlineOf, fx as leaseFx, restoreLeases, transition as leaseTransition } from '../server/services/realtime/socket-lease';
import type { LeaseEffect, LeaseEvent, SocketAttachment } from '../server/services/realtime/socket-lease';
import { encodeBoardBatch, encodeBoardDeleted, encodeRoomSignal } from '../server/services/realtime/wire';

// Signal room for one thread ("thread:{id}") or board ("board:{slug}") (design spec §2.3). A thin driver over
// three automata: the thread room (packages/domain/src/room.ts) for sockets and `posted`, the board batch
// (services/realtime/board-batch.ts) for board changes, and the socket leases (services/realtime/socket-lease.ts)
// for who may still hear a signal and the alarm they share with the batch. It hibernates, so it keeps no fields:
// every event rebuilds the state from ctx, runs one transition, and runs fx only when the state changed.

const LAST_NO_KEY = 'lastNo';
const PENDING_KEY = 'pending';
const DELETED_KEY = 'deleted';
const PLACEMENTS_KEY = 'placements';

/** send / close throw on a socket that is already closing; the client recovers by its periodic pull. */
const sendQuietly = (ws: WebSocket, data: string): void => {
  try {
    ws.send(data);
  } catch (error) {
    console.warn('[RoomDO] send failed', error);
  }
};

const closeQuietly = (ws: WebSocket, code: number, reason: string): void => {
  try {
    ws.close(code, reason);
  } catch (error) {
    console.warn('[RoomDO] close failed', error);
  }
};

export class RoomDO extends DurableObject<Env> {
  static {
    // oxlint-disable-next-line typescript/unbound-method -- retryable() marks the prototype function itself
    retryable(this.prototype.notify);
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Heartbeats are answered by the runtime without waking the DO.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  override async fetch(request: Request): Promise<Response> {
    if (!isWebSocketUpgrade(request)) return new Response('expected a WebSocket upgrade', { status: 426 });
    const admitted = admitUntil(request.headers.get(SESSION_END_HEADER), Date.now());
    if (admitted.kind === 'refused') return new Response('the session is over', { status: 401 });
    // The service set the tag from the verified principal; the count is rebuilt from the hibernated sockets.
    const tag = roomTag(request.headers.get(ROOM_TAG_HEADER));
    switch (admit({ room: this.ctx.getWebSockets().length, fromClient: this.ctx.getWebSockets(tag).length })) {
      case 'tooMany':
        return new Response('too many connections', { status: 429, headers: { 'retry-after': String(ADMISSION_RETRY_AFTER_MS / 1000) } });
      case 'accept':
        return this.#accept(tag, { deadline: admitted.deadline });
    }
  }

  /** Idempotent (lastNo is kept as the max; a deletion is only relayed; a board change merges by postCount and a move is ordered by its number), so marked retryable. */
  async notify(call: RoomCall): Promise<void> {
    switch (call.kind) {
      case 'posted':
        await this.#room({ kind: 'notify', lastNo: call.lastNo });
        return;
      case 'deleted':
        await this.#room({ kind: 'notifyDeleted', no: call.no });
        return;
      case 'board':
        await this.#board({ kind: 'notify', change: call.change });
        return;
      case 'boardDeleted':
        await this.#board({ kind: 'boardDeleted' });
        return;
    }
  }

  override async alarm(): Promise<void> {
    await this.#board({ kind: 'alarm' });
    await this.#settle();
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.#room({ kind: 'message', socket: ws, frame: classifyFrame(message) });
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    await this.#room({ kind: 'closed', socket: ws, code, reason });
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.#room({ kind: 'errored', socket: ws });
  }

  async #accept(tag: string, attachment: SocketAttachment): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [tag]);
    server.serializeAttachment(attachment);
    await this.#room({ kind: 'accept', socket: server });
    await this.#settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  async #room(event: RoomEvent<WebSocket>): Promise<void> {
    const state = restoreRoom(await this.ctx.storage.get<number>(LAST_NO_KEY));
    const next = roomTransition(state, event);
    if (next === state) return;
    for (const effect of roomFx(next)) await this.#runRoom(effect);
  }

  async #runRoom(effect: RoomEffect<WebSocket>): Promise<void> {
    switch (effect.kind) {
      case 'send':
        await this.#signal([effect.socket], encodeRoomSignal(effect.signal));
        return;
      case 'broadcast':
        await this.#signal(this.ctx.getWebSockets(), encodeRoomSignal(effect.signal));
        return;
      case 'storeLastNo':
        await this.ctx.storage.put(LAST_NO_KEY, effect.lastNo);
        return;
      case 'closeSocket':
        closeQuietly(effect.socket, effect.code, effect.reason);
        return;
    }
  }

  async #board(event: BoardBatchEvent): Promise<void> {
    const alarm = batchAlarmMark(await this.ctx.storage.getAlarm(), Date.now());
    const state = restoreBoardBatch(
      await this.ctx.storage.get<BoardBatch>(PENDING_KEY),
      alarm,
      await this.ctx.storage.get<readonly ThreadID[]>(DELETED_KEY),
      await this.ctx.storage.get<readonly Placement[]>(PLACEMENTS_KEY),
    );
    const next = batchTransition(state, event);
    if (next === state) return;
    for (const effect of batchFx(next)) await this.#runBoard(effect);
  }

  async #runBoard(effect: BoardBatchEffect): Promise<void> {
    switch (effect.kind) {
      case 'storePending':
        await this.ctx.storage.put(PENDING_KEY, effect.pending);
        return;
      case 'storeDeleted':
        await this.ctx.storage.put(DELETED_KEY, effect.deleted);
        return;
      case 'storePlacements':
        await this.ctx.storage.put(PLACEMENTS_KEY, effect.placements);
        return;
      case 'setAlarm':
        await this.ctx.storage.setAlarm(Date.now() + effect.delayMs);
        return;
      case 'clearPending':
        await this.ctx.storage.delete(PENDING_KEY);
        return;
      case 'broadcast':
        await this.#signal(this.ctx.getWebSockets(), encodeBoardBatch(effect.batch));
        return;
      case 'broadcastBoardDeleted':
        await this.#signal(this.ctx.getWebSockets(), encodeBoardDeleted());
        return;
    }
  }

  /** Sends to the sockets still within their deadline and closes the others. */
  async #signal(sockets: readonly WebSocket[], data: string): Promise<void> {
    await this.#lease(sockets, { kind: 'signal', data, now: Date.now() });
  }

  /** Closes every expired socket and makes sure the alarm covers the next deadline and a pending batch. */
  async #settle(): Promise<void> {
    const alarm = await this.ctx.storage.getAlarm();
    const batch = (await this.ctx.storage.get<BoardBatch>(PENDING_KEY)) === undefined ? 'empty' : 'pending';
    await this.#lease(this.ctx.getWebSockets(), { kind: 'settle', now: Date.now(), alarm, batch });
  }

  /** A closing socket can still be listed; only open ones hold a lease. */
  async #lease(sockets: readonly WebSocket[], event: LeaseEvent): Promise<void> {
    const open = sockets.filter((ws) => ws.readyState === WebSocket.OPEN);
    const state = restoreLeases(open.map((socket) => ({ socket, deadline: deadlineOf(socket.deserializeAttachment()) })));
    for (const effect of leaseFx(leaseTransition(state, event))) await this.#runLease(effect);
  }

  async #runLease(effect: LeaseEffect<WebSocket>): Promise<void> {
    switch (effect.kind) {
      case 'closeSocket':
        closeQuietly(effect.socket, effect.code, effect.reason);
        return;
      case 'send':
        sendQuietly(effect.socket, effect.data);
        return;
      case 'setAlarm':
        await this.ctx.storage.setAlarm(effect.at);
        return;
    }
  }
}
