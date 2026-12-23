import { createServer } from 'node:http';
import { connect } from 'node:net';

import { describe, expect, it, vi } from 'vitest';

import {
  CALLBACK_PATH,
  fx,
  listenForCallback,
  parseCallback,
  transition,
  type CallbackError,
  type CallbackListener,
  type ListenerEvent,
  type ListenerState,
  type StateMismatch,
} from './oauth-callback.ts';
import { err, fromPromise, ok, type Result } from './result.ts';

const at = (query: string): URL => new URL(`http://127.0.0.1:4567/callback?${query}`);

describe('parseCallback', () => {
  const cases: readonly (readonly [string, string, Result<string, CallbackError | StateMismatch>])[] = [
    ['a code with the expected state', 'code=c-1&state=s-1', ok('c-1')],
    ['a denied login', 'error=access_denied&state=s-1', err({ kind: 'denied', error: 'access_denied' })],
    ['a code with another state', 'code=c-1&state=other', err({ kind: 'stateMismatch' })],
    ['a longer state that starts the same', 'code=c-1&state=s-10', err({ kind: 'stateMismatch' })],
    ['no state', 'code=c-1', err({ kind: 'stateMismatch' })],
    ['a denial with another state', 'error=access_denied&state=other', err({ kind: 'stateMismatch' })],
    ['no code', 'state=s-1', err({ kind: 'codeMissing' })],
    ['an empty code', 'code=&state=s-1', err({ kind: 'codeMissing' })],
  ];

  it.each(cases)('%s', (_name, query, expected) => {
    expect(parseCallback(at(query), 's-1')).toEqual(expected);
  });

  it('refuses an empty state even when none was expected', () => {
    expect(parseCallback(at('code=c-1&state='), '')).toEqual(err({ kind: 'stateMismatch' }));
  });
});

describe('the listener machine', () => {
  const FIRST = ok('c-1');
  const waiting: ListenerState = { kind: 'waiting' };
  const answering: ListenerState = { kind: 'answering', answer: FIRST };
  const settled: ListenerState = { kind: 'closed', answer: FIRST };
  const abandoned: ListenerState = { kind: 'closed', answer: null };
  const stray: ListenerEvent = { kind: 'strayed' };
  const answered: ListenerEvent = { kind: 'answered', answer: err({ kind: 'codeMissing' }) };
  const pageSent: ListenerEvent = { kind: 'pageSent' };
  const timedOut: ListenerEvent = { kind: 'timedOut' };
  const closed: ListenerEvent = { kind: 'closed' };

  it.each<[ListenerState, ListenerEvent, ListenerState]>([
    [waiting, stray, waiting],
    [waiting, answered, { kind: 'answering', answer: answered.answer }],
    [waiting, pageSent, waiting],
    [waiting, timedOut, { kind: 'closed', answer: err({ kind: 'timeout' }) }],
    [waiting, closed, abandoned],
    [answering, stray, answering],
    [answering, answered, answering],
    [answering, pageSent, settled],
    [answering, timedOut, settled],
    [answering, closed, settled],
    [settled, stray, settled],
    [settled, answered, settled],
    [settled, pageSent, settled],
    [settled, timedOut, settled],
    [settled, closed, settled],
    [abandoned, answered, abandoned],
    [abandoned, timedOut, abandoned],
  ])('%j on %j is %j', (state, event, next) => {
    expect(transition(state, event)).toEqual(next);
  });

  it.each<[ListenerState, ReturnType<typeof fx>]>([
    [waiting, { kind: 'none' }],
    [answering, { kind: 'none' }],
    [settled, { kind: 'stop', answer: FIRST }],
    [abandoned, { kind: 'stop', answer: null }],
  ])('%j does %j', (state, effect) => {
    expect(fx(state)).toEqual(effect);
  });
});

const listening = async (state: string, timeoutMS: number): Promise<CallbackListener> => {
  const listener = await listenForCallback(state, timeoutMS);
  if (!listener.ok) throw new Error(`listen failed: ${listener.error.kind}`);
  return listener.value;
};

const portClosed = async (url: string): Promise<boolean> => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2_000) });
    return false;
  } catch {
    return true;
  }
};

describe('listenForCallback', () => {
  it('names a redirect URI on 127.0.0.1 with the callback path', async () => {
    const listener = await listening('s-1', 5_000);
    const url = new URL(listener.redirectURI);
    listener.close();
    expect(url.protocol).toBe('http:');
    expect(url.hostname).toBe('127.0.0.1');
    expect(url.pathname).toBe(CALLBACK_PATH);
    expect(CALLBACK_PATH).toBe('/callback');
    expect(Number(url.port)).toBeGreaterThan(0);
  });

  it('takes the code, answers a page without it, and closes the port', async () => {
    const listener = await listening('s-1', 5_000);
    const page = await fetch(`${listener.redirectURI}?code=secret-code-1&state=s-1`);
    const body = await page.text();
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('connection')).toBe('close');
    expect(body).toContain('<h1>ログインしました</h1><p>bot-2ch-memory がログインを受け取りました。このタブは閉じてかまいません。</p>');
    expect(body).not.toContain('secret-code-1');
    expect(await listener.code).toEqual(ok('secret-code-1'));
    expect(await portClosed(listener.redirectURI)).toBe(true);
  });

  it('lets other paths (a favicon) pass without ending the wait', async () => {
    const listener = await listening('s-1', 5_000);
    const favicon = await fetch(new URL('/favicon.ico', listener.redirectURI));
    expect(favicon.status).toBe(404);
    expect(await favicon.text()).toBe('');
    await fetch(`${listener.redirectURI}?code=c-2&state=s-1`);
    expect(await listener.code).toEqual(ok('c-2'));
  });

  it.each([
    ['a wrong state', '?code=forged-code&state=forged'],
    ['no state', '?code=forged-code'],
    ['a denial with a wrong state', '?error=access_denied&state=forged'],
    ['no query', ''],
  ])('answers 400 to %s and waits on for the genuine answer', async (_name, query) => {
    const listener = await listening('s-1', 5_000);
    const page = await fetch(`${listener.redirectURI}${query}`);
    const body = await page.text();
    expect(page.status).toBe(400);
    expect(body).toContain('<h1>このログインの応答ではありません</h1><p>bot-2ch-memory はこの応答を使わず、ログインを待ち続けています。このタブは閉じてかまいません。</p>');
    expect(body).not.toContain('forged-code');
    expect((await fetch(`${listener.redirectURI}?code=c-1&state=s-1`)).status).toBe(200);
    expect(await listener.code).toEqual(ok('c-1'));
    expect(await portClosed(listener.redirectURI)).toBe(true);
  });

  it('is not kept open past its timeout by answers with a wrong state', async () => {
    const listener = await listening('s-1', 300);
    const startedAt = performance.now();
    const stray = setInterval(() => void fromPromise(fetch(`${listener.redirectURI}?state=forged`), String), 50);
    const answer = await listener.code;
    clearInterval(stray);
    expect(answer).toEqual(err({ kind: 'timeout' }));
    expect(performance.now() - startedAt).toBeLessThan(3_000);
  });

  it('answers 404 to a request target that is no URL, and waits on', async () => {
    const listener = await listening('s-1', 5_000);
    const socket = connect(Number(new URL(listener.redirectURI).port), '127.0.0.1');
    const answered = new Promise<string>((resolve) => socket.once('data', (data) => resolve(data.toString())));
    socket.write('GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    expect(await answered).toMatch(/^HTTP\/1\.1 404 /);
    socket.destroy();
    await fetch(`${listener.redirectURI}?code=c-1&state=s-1`);
    expect(await listener.code).toEqual(ok('c-1'));
  });

  it('ends on a denial without echoing the error into the page', async () => {
    const listener = await listening('s-1', 5_000);
    const page = await fetch(`${listener.redirectURI}?error=%3Cscript%3E&state=s-1`);
    expect(page.status).toBe(400);
    expect(await page.text()).not.toContain('<script>');
    expect(await listener.code).toEqual(err({ kind: 'denied', error: '<script>' }));
    expect(await portClosed(listener.redirectURI)).toBe(true);
  });

  it('times out when no answer comes, and closes the port', async () => {
    const listener = await listening('s-1', 50);
    expect(await listener.code).toEqual(err({ kind: 'timeout' }));
    expect(await portClosed(listener.redirectURI)).toBe(true);
  });

  it('keeps the first answer when the timeout fires later', async () => {
    const listener = await listening('s-1', 100);
    await fetch(`${listener.redirectURI}?code=c-3&state=s-1`);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await listener.code).toEqual(ok('c-3'));
  });

  it('stops listening on close, and close may be called twice', async () => {
    const listener = await listening('s-1', 5_000);
    listener.close();
    listener.close();
    expect(await portClosed(listener.redirectURI)).toBe(true);
  });

  it('has no answer after a close without one', async () => {
    const listener = await listening('s-1', 5_000);
    listener.close();
    expect(await portClosed(listener.redirectURI)).toBe(true);
    expect(await Promise.race([listener.code, Promise.resolve('still open')])).toBe('still open');
  });

  it('drops a connection whose request is still coming on close, so the process can exit', async () => {
    const listener = await listening('s-1', 5_000);
    const socket = connect(Number(new URL(listener.redirectURI).port), '127.0.0.1');
    socket.on('error', () => undefined);
    await new Promise((resolve) => socket.once('connect', resolve));
    socket.write('GET /callback HTTP/1.1\r\nHost: 127.0.0.1\r\n');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const dropped = new Promise((resolve) => socket.once('close', resolve));
    listener.close();
    expect(await Promise.race([dropped.then(() => 'dropped'), new Promise((resolve) => setTimeout(() => resolve('still open'), 1_000))])).toBe('dropped');
    socket.destroy();
  });

  it('clears its timer on close, so the process can exit', async () => {
    const timers = (): number => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const before = timers();
    const listener = await listening('s-1', 60_000);
    expect(timers()).toBe(before + 1);
    listener.close();
    expect(timers()).toBe(before);
  });

  // The listener's own timer, found by its delay: the worker's timer count also moves with fetch's sockets under load.
  it('clears its timer once the answer came', async () => {
    const set = vi.spyOn(globalThis, 'setTimeout');
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    try {
      const listener = await listening('s-1', 60_000);
      const timer = set.mock.results[set.mock.calls.findIndex(([, ms]) => ms === 60_000)]?.value;
      const cleared = (): boolean => clear.mock.calls.some(([id]) => id === timer);
      expect({ found: timer !== undefined, cleared: cleared() }).toEqual({ found: true, cleared: false });
      await fetch(`${listener.redirectURI}?code=c-4&state=s-1`);
      expect(await listener.code).toEqual(ok('c-4'));
      expect(cleared()).toBe(true);
    } finally {
      set.mockRestore();
      clear.mockRestore();
    }
  });
});

describe('listenForCallback on a busy port', () => {
  it('is a listen error, not a throw', async () => {
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const address = blocker.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const listener = await listenForCallback('s-1', 5_000, port);
    blocker.close();
    expect(listener).toEqual(err({ kind: 'listen', message: expect.stringContaining('EADDRINUSE') }));
  });
});
