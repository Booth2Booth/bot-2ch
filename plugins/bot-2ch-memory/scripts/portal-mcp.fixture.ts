import { randomUUID } from 'node:crypto';

import { createFakeOAuth, FAKE_PORTAL_URL, type FakeOAuth, type FakeOAuthOptions } from './oauth.fixture.ts';
import { fieldOf } from './values.ts';

export type PortalMethod = 'initialize' | 'notifications/initialized' | 'tools/call';

/** One authenticated request to the fake Portal MCP (a request without a bearer goes to the fake OAuth). */
export type PortalRequest = {
  readonly method: string;
  readonly token: string;
  readonly sessionID: string | null;
  readonly body: unknown;
  readonly redirect: string | null;
  readonly signal: AbortSignal | null;
};

export type ToolAnswer = { readonly isError: boolean; readonly value: unknown };

export type FakePortal = {
  readonly oauth: FakeOAuth;
  readonly fetchFn: typeof fetch;
  readonly requests: () => readonly PortalRequest[];
  readonly requestsOf: (method: PortalMethod) => readonly PortalRequest[];
  /** What tools/call answers; by default `{ isError: false, value: { called: name } }`. */
  readonly answerTool: (answer: (name: string, args: unknown) => ToolAnswer) => void;
  /** Access answers 401 to this token from now on (a refreshed one still works). */
  readonly rejectToken: (token: string) => void;
  /** Access answers 401 to every token from now on. */
  readonly rejectEveryToken: () => void;
  /** The Portal forgets every session it has opened (the next tools/call with one answers 404). */
  readonly dropSessions: () => void;
  /** Every tools/call answers 404, as if each session lapsed right after it opened. */
  readonly keepDroppingSessions: () => void;
  /** Every Portal answer waits this long first (it still stops when the request's signal aborts). */
  readonly delayAnswers: (ms: number) => void;
  /** Answers the next request of this method with this response instead (queued: one response per request). */
  readonly answerNext: (method: PortalMethod, response: Response) => void;
  readonly liveSessions: () => readonly string[];
};

const SSE_HEADERS = { 'content-type': 'text/event-stream' };

const sse = (message: unknown, headers: Readonly<Record<string, string>> = {}): Response =>
  new Response(`event: message\nid: 1\ndata: ${JSON.stringify(message)}\n\n`, { status: 200, headers: { ...SSE_HEADERS, ...headers } });

const unauthorized = (): Response => new Response(null, { status: 401, headers: { 'www-authenticate': 'Bearer realm="OAuth", error="invalid_token"' } });

const bearerOf = (headers: Headers): string | null => {
  const value = headers.get('authorization');
  return value?.startsWith('Bearer ') === true ? value.slice('Bearer '.length) : null;
};

const parseBody = (body: string): unknown => {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
};

/** Resolves after ms, or rejects with the signal's reason once it aborts, as a slow server would. */
export const delay = (ms: number, signal: AbortSignal | null): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

const toolResult = (id: unknown, answer: ToolAnswer): unknown => ({
  jsonrpc: '2.0',
  id,
  result: { isError: answer.isError, content: [{ type: 'text', text: JSON.stringify(answer.value) }] },
});

const recordOf = (request: Request, token: string, body: unknown, init: RequestInit | undefined): PortalRequest => {
  const method = fieldOf(body, 'method');
  return {
    method: typeof method === 'string' ? method : '',
    token,
    sessionID: request.headers.get('mcp-session-id'),
    body,
    redirect: init?.redirect ?? null,
    signal: init?.signal ?? null,
  };
};

/** A fake MCP Server Portal in front of createFakeOAuth: Access checks the bearer, then the Portal the session. */
// oxlint-disable-next-line max-lines-per-function, max-statements -- one closure holds the fake server's state
export const createFakePortal = (options: FakeOAuthOptions = {}): FakePortal => {
  const oauth = createFakeOAuth(options);
  let requests: readonly PortalRequest[] = [];
  let live: ReadonlySet<string> = new Set();
  let rejected: ReadonlySet<string> = new Set();
  let rejectAll = false;
  let dropAlways = false;
  let delayMS = 0;
  let next: readonly { readonly method: string; readonly response: Response }[] = [];
  let tool = (name: string, _args: unknown): ToolAnswer => ({ isError: false, value: { called: name } });

  const isAccepted = (token: string): boolean => !rejectAll && !rejected.has(token) && oauth.isLiveAccessToken(token);

  const initialize = (id: unknown): Response => {
    const sessionID = `sess-${randomUUID()}`;
    live = new Set([...live, sessionID]);
    return sse({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake-portal', version: '0' } } }, { 'mcp-session-id': sessionID });
  };

  const callTool = (request: PortalRequest): Response => {
    if (dropAlways || request.sessionID === null || !live.has(request.sessionID)) return new Response('session not found', { status: 404 });
    const params = fieldOf(request.body, 'params');
    const name = fieldOf(params, 'name');
    return sse(toolResult(fieldOf(request.body, 'id'), tool(typeof name === 'string' ? name : '', fieldOf(params, 'arguments'))));
  };

  const answer = (request: PortalRequest): Response => {
    if (!isAccepted(request.token)) return unauthorized();
    switch (request.method) {
      case 'initialize':
        return initialize(fieldOf(request.body, 'id'));
      case 'notifications/initialized':
        return new Response(null, { status: request.sessionID !== null && live.has(request.sessionID) ? 202 : 404 });
      case 'tools/call':
        return callTool(request);
      default:
        return new Response('unknown method', { status: 400 });
    }
  };

  const takeNext = (method: string): Response | null => {
    const found = next.find((entry) => entry.method === method);
    if (found === undefined) return null;
    next = next.filter((entry) => entry !== found);
    return found.response;
  };

  const fetchFn: typeof fetch = async (input, init) => {
    const request = new Request(input, { ...init, signal: null });
    const token = bearerOf(request.headers);
    if (request.method !== 'POST' || request.url !== FAKE_PORTAL_URL || token === null) return oauth.fetchFn(input, init);
    init?.signal?.throwIfAborted();
    const recorded = recordOf(request, token, parseBody(await request.text()), init);
    requests = [...requests, recorded];
    if (delayMS > 0) await delay(delayMS, recorded.signal);
    return takeNext(recorded.method) ?? answer(recorded);
  };

  return {
    oauth,
    fetchFn,
    requests: () => requests,
    requestsOf: (method) => requests.filter((request) => request.method === method),
    answerTool: (handler) => {
      tool = handler;
    },
    rejectToken: (token) => {
      rejected = new Set([...rejected, token]);
    },
    rejectEveryToken: () => {
      rejectAll = true;
    },
    dropSessions: () => {
      live = new Set();
    },
    keepDroppingSessions: () => {
      dropAlways = true;
    },
    delayAnswers: (ms) => {
      delayMS = ms;
    },
    answerNext: (method, response) => {
      next = [...next, { method, response }];
    },
    liveSessions: () => [...live],
  };
};
