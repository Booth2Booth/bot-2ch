import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { recordingFS } from './platform.fixture.ts';
import { settlingFetch } from './http-reply.fixture.ts';
import type { HttpFetch } from './platform.ts';
import { createFileSessionStore, openSession } from './portal-session.ts';
import { err, ok } from './result.ts';

const PORTAL = 'https://portal.example.com/mcp';
const TOKEN = 'access-token-1';
const CLIENT_A = async (): Promise<string | null> => 'client-a';
const CLIENT_B = async (): Promise<string | null> => 'client-b';
const NO_CLIENT = async (): Promise<string | null> => null;

let made: readonly string[] = [];
const freshDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bot2ch-session-'));
  made = [...made, dir];
  return dir;
};
afterEach(async () => {
  await Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true })));
  made = [];
});

describe('createFileSessionStore', () => {
  it('has removed the temp file by the time a failed save answers', async () => {
    const dir = await freshDir();
    await mkdir(join(dir, 'portal-session.json', 'blocker'), { recursive: true });
    const { fs, settled } = recordingFS(new Set(['remove']));
    await expect(createFileSessionStore(fs, dir, PORTAL, CLIENT_A).save('sess-1')).rejects.toHaveProperty('code');
    expect(settled()).toContain('remove');
    expect(await readdir(dir)).toEqual(['portal-session.json']);
  });

  it('has removed the file by the time clear answers', async () => {
    const dir = await freshDir();
    const { fs, settled } = recordingFS(new Set(['remove']));
    const store = createFileSessionStore(fs, dir, PORTAL, CLIENT_A);
    await store.save('sess-1');
    await store.clear();
    expect(settled()).toContain('remove');
    expect(await readdir(dir)).toEqual([]);
  });

  // Windows has no POSIX modes.
  it.runIf(process.platform !== 'win32')('keeps the file and a data dir it makes to their owner', async () => {
    const dir = join(await freshDir(), 'data');
    await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).save('sess-1');
    const modes = await Promise.all([dir, join(dir, 'portal-session.json')].map(async (path) => (await stat(path)).mode & 0o777));
    expect(modes).toEqual([0o700, 0o600]);
  });

  it('loads what was saved', async () => {
    const store = createFileSessionStore(nodeFS, await freshDir(), PORTAL, CLIENT_A);
    await store.save('sess-1');
    expect(await store.load()).toBe('sess-1');
  });

  it('loads null before anything was saved', async () => {
    expect(await createFileSessionStore(nodeFS, await freshDir(), PORTAL, CLIENT_A).load()).toBeNull();
  });

  it('loads null for a store of another portal', async () => {
    const dir = await freshDir();
    await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).save('sess-1');
    expect(await createFileSessionStore(nodeFS, dir, 'https://other.example.com/mcp', CLIENT_A).load()).toBeNull();
  });

  it('loads null after a login under another client', async () => {
    const dir = await freshDir();
    await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).save('sess-1');
    expect(await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_B).load()).toBeNull();
    expect(await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).load()).toBe('sess-1');
  });

  it('loads null while logged out, even for a session saved while logged out', async () => {
    const dir = await freshDir();
    await createFileSessionStore(nodeFS, dir, PORTAL, NO_CLIENT).save('sess-1');
    expect(await createFileSessionStore(nodeFS, dir, PORTAL, NO_CLIENT).load()).toBeNull();
    await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).save('sess-2');
    expect(await createFileSessionStore(nodeFS, dir, PORTAL, NO_CLIENT).load()).toBeNull();
  });

  it('saves the portal and the client next to the session', async () => {
    const dir = await freshDir();
    await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).save('sess-1');
    expect(JSON.parse(readFileSync(join(dir, 'portal-session.json'), 'utf8'))).toEqual({ portalURL: PORTAL, clientID: 'client-a', sessionID: 'sess-1' });
  });

  it.each([
    'not json',
    '{"portalURL":"https://portal.example.com/mcp","clientID":"client-a"}',
    '{"portalURL":1,"clientID":"client-a","sessionID":"x"}',
    '{"portalURL":"https://portal.example.com/mcp","sessionID":"x"}',
    '{"portalURL":"https://portal.example.com/mcp","clientID":"client-a","sessionID":1}',
    'null',
    '[]',
  ])('loads null for a broken file: %s', async (text) => {
    const dir = await freshDir();
    await writeFile(join(dir, 'portal-session.json'), text);
    expect(await createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).load()).toBeNull();
  });

  it('clears, and clearing twice does not throw', async () => {
    const store = createFileSessionStore(nodeFS, await freshDir(), PORTAL, CLIENT_A);
    await store.save('sess-1');
    await store.clear();
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('rejects a save whose rename fails, and leaves no temp file', async () => {
    const dir = await freshDir();
    await mkdir(join(dir, 'portal-session.json'));
    await expect(createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A).save('sess-1')).rejects.toThrow(/portal-session\.json/);
    expect(await readdir(dir)).toEqual(['portal-session.json']);
  });

  it('leaves no temp file behind and keeps the last save', async () => {
    const dir = await freshDir();
    const store = createFileSessionStore(nodeFS, dir, PORTAL, CLIENT_A);
    await store.save('sess-1');
    await store.save('sess-2');
    expect(await store.load()).toBe('sess-2');
    expect(await readdir(dir)).toEqual(['portal-session.json']);
  });
});

type Seen = { readonly body: Record<string, unknown>; readonly headers: Record<string, string>; readonly redirect: string | undefined; readonly signal: AbortSignal | null | undefined };

const sseBody = (message: unknown): string => `event: message\nid: 1\ndata: ${JSON.stringify(message)}\n\n`;
const initResult = { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } };

const fakeFetch = (responses: readonly Response[]): { fetchFn: typeof fetch; seen: Seen[] } => {
  const seen: Seen[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    seen.push({ body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>, headers, redirect: init?.redirect, signal: init?.signal });
    const next = responses[seen.length - 1];
    return Promise.resolve(next ?? new Response(null, { status: 500 }));
  };
  return { fetchFn, seen };
};

const initResponse = (sessionID: string | null): Response =>
  new Response(sseBody(initResult), { status: 200, headers: { 'content-type': 'text/event-stream', ...(sessionID === null ? {} : { 'mcp-session-id': sessionID }) } });

const open = (fetchFn: typeof fetch) => openSession({ portalURL: PORTAL, token: TOKEN, fetchFn, timeoutMS: 1000 });

describe('openSession', () => {
  // An answer dropped unread is cancelled, so no half-read socket outlives the hook's run (#59).
  it('cancels the body of the initialized acknowledgement, which it never reads', async () => {
    const ack = settlingFetch(202);
    let calls = 0;
    const fetchFn: HttpFetch = async (url, init) => {
      calls = calls + 1;
      return calls === 1 ? initResponse('sess-9') : ack.fetchFn(url, init);
    };
    expect(await openSession({ portalURL: PORTAL, token: TOKEN, fetchFn, timeoutMS: 1000 })).toEqual(ok('sess-9'));
    expect({ answers: ack.answers(), unsettled: ack.unsettled() }).toEqual({ answers: 1, unsettled: 0 });
  });

  it.each([200, 202, 401, 403, 500])('reads or cancels every answer of %i', async (status) => {
    const answers = settlingFetch(status);
    await openSession({ portalURL: PORTAL, token: TOKEN, fetchFn: answers.fetchFn, timeoutMS: 1000 });
    expect(answers.answers()).toBeGreaterThan(0);
    expect(answers.unsettled()).toBe(0);
  });

  it('sends initialize, then notifications/initialized with the session id and the bearer token', async () => {
    const { fetchFn, seen } = fakeFetch([initResponse('sess-9'), new Response(null, { status: 202 })]);
    expect(await open(fetchFn)).toEqual(ok('sess-9'));
    const version = (JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')) as { version: string }).version;
    expect(seen.map((s) => s.body['method'])).toEqual(['initialize', 'notifications/initialized']);
    expect(seen[0]?.body).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bot-2ch-memory', version } },
    });
    expect(seen[1]?.body).toEqual({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(seen[0]?.headers['authorization']).toBe(`Bearer ${TOKEN}`);
    expect(seen[0]?.headers['mcp-session-id']).toBeUndefined();
    expect(seen[0]?.headers['content-type']).toBe('application/json');
    expect(seen[1]?.headers['authorization']).toBe(`Bearer ${TOKEN}`);
    expect(seen[1]?.headers['mcp-session-id']).toBe('sess-9');
    expect(seen[1]?.headers['accept']).toBe('application/json, text/event-stream');
  });

  it('never follows a redirect and sends both requests under the signal it is given', async () => {
    const { fetchFn, seen } = fakeFetch([initResponse('s'), new Response(null, { status: 202 })]);
    const { signal } = new AbortController();
    await openSession({ portalURL: PORTAL, token: TOKEN, fetchFn, timeoutMS: 1000, signal });
    expect(seen.map((s) => s.redirect)).toEqual(['manual', 'manual']);
    expect(seen.map((s) => s.signal)).toEqual([signal, signal]);
  });

  it('keeps its own timeout without a signal', async () => {
    const { fetchFn, seen } = fakeFetch([initResponse('s'), new Response(null, { status: 202 })]);
    await open(fetchFn);
    expect(seen[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([300, 302, 399])('reads a %i to initialize as portalDenied (Access sends a refused user to its login)', async (code) => {
    expect(await open(fakeFetch([new Response(null, { status: code, headers: { location: 'https://example.cloudflareaccess.com/' } })]).fetchFn)).toEqual(
      err({ kind: 'unauthorized', reason: 'portalDenied' }),
    );
  });

  it('reads a 400 to initialize as an http error', async () => {
    expect(await open(fakeFetch([new Response(null, { status: 400 })]).fetchFn)).toEqual(err({ kind: 'http', status: 400 }));
  });

  it('accepts any 2xx on the initialized notification and reads a 3xx there as portalDenied', async () => {
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 200 })]).fetchFn)).toEqual(ok('s'));
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 299 })]).fetchFn)).toEqual(ok('s'));
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 300 })]).fetchFn)).toEqual(err({ kind: 'unauthorized', reason: 'portalDenied' }));
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 399 })]).fetchFn)).toEqual(err({ kind: 'unauthorized', reason: 'portalDenied' }));
  });

  it('is a network error when the initialize body cannot be read', async () => {
    const body = new ReadableStream({ start: (controller) => controller.error(new Error('cut')) });
    const broken = new Response(body, { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 's' } });
    expect(await open(fakeFetch([broken]).fetchFn)).toMatchObject({ ok: false, error: { kind: 'network' } });
  });

  it('reads a plain JSON initialize response too', async () => {
    const json = new Response(JSON.stringify(initResult), { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 's' } });
    expect(await open(fakeFetch([json, new Response(null, { status: 202 })]).fetchFn)).toEqual(ok('s'));
  });

  it('maps a 401 to notLoggedIn', async () => {
    expect(await open(fakeFetch([new Response(null, { status: 401 })]).fetchFn)).toEqual(err({ kind: 'unauthorized', reason: 'notLoggedIn' }));
  });

  it('maps a 401 on the initialized notification to notLoggedIn', async () => {
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 401 })]).fetchFn)).toEqual(err({ kind: 'unauthorized', reason: 'notLoggedIn' }));
  });

  it('maps a 403 to portalDenied, on initialize and on the initialized notification', async () => {
    expect(await open(fakeFetch([new Response(null, { status: 403 })]).fetchFn)).toEqual(err({ kind: 'unauthorized', reason: 'portalDenied' }));
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 403 })]).fetchFn)).toEqual(err({ kind: 'unauthorized', reason: 'portalDenied' }));
  });

  it('maps another status to http', async () => {
    expect(await open(fakeFetch([new Response(null, { status: 503 })]).fetchFn)).toEqual(err({ kind: 'http', status: 503 }));
    expect(await open(fakeFetch([initResponse('s'), new Response(null, { status: 404 })]).fetchFn)).toEqual(err({ kind: 'http', status: 404 }));
  });

  it('is a protocol error without a session id header', async () => {
    const result = await open(fakeFetch([initResponse(null)]).fetchFn);
    expect(result).toEqual(err({ kind: 'protocol', message: 'no mcp-session-id in the initialize response' }));
  });

  it('is a protocol error with an empty session id header', async () => {
    const result = await open(fakeFetch([initResponse('')]).fetchFn);
    expect(result).toEqual(err({ kind: 'protocol', message: 'no mcp-session-id in the initialize response' }));
  });

  it('is a protocol error when the body is not a message', async () => {
    const bad = new Response('nope', { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 's' } });
    const result = await open(fakeFetch([bad]).fetchFn);
    expect(result).toMatchObject({ ok: false, error: { kind: 'protocol' } });
  });

  it('is a network error when fetch throws, without the token in the message', async () => {
    const fetchFn: typeof fetch = () => Promise.reject(new Error('reset'));
    expect(await open(fetchFn)).toEqual(err({ kind: 'network', message: 'reset' }));
  });
});
