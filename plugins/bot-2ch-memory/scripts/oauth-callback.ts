import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { err, fromThrowable, ok, type Result } from './result.ts';

/** The code is a secret: no error and no page carries it. */
export type CallbackError =
  | { readonly kind: 'denied'; readonly error: string }
  | { readonly kind: 'codeMissing' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'listen'; readonly message: string };

/** An answer to no request of ours: it never ends the wait. */
export type StateMismatch = { readonly kind: 'stateMismatch' };

export type Answer = Result<string, CallbackError>;

/** What a listener waits for and what it has (specs/memory-login-callback.qnt). answer is null when it was closed without one. */
export type ListenerState = { readonly kind: 'waiting' } | { readonly kind: 'answering'; readonly answer: Answer } | { readonly kind: 'closed'; readonly answer: Answer | null };

export type ListenerEvent =
  | { readonly kind: 'strayed' }
  | { readonly kind: 'answered'; readonly answer: Answer }
  /** The page of the answer is out, or the browser left. */
  | { readonly kind: 'pageSent' }
  | { readonly kind: 'timedOut' }
  | { readonly kind: 'closed' };

export type ListenerEffect = { readonly kind: 'none' } | { readonly kind: 'stop'; readonly answer: Answer | null };

const fromWaiting = (state: Extract<ListenerState, { readonly kind: 'waiting' }>, event: ListenerEvent): ListenerState => {
  switch (event.kind) {
    case 'strayed':
    case 'pageSent':
      return state;
    case 'answered':
      return { kind: 'answering', answer: event.answer };
    case 'timedOut':
      return { kind: 'closed', answer: err({ kind: 'timeout' }) };
    case 'closed':
      return { kind: 'closed', answer: null };
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

// The answer is already in: whatever ends the wait now, it stands.
const fromAnswering = (state: Extract<ListenerState, { readonly kind: 'answering' }>, event: ListenerEvent): ListenerState => {
  switch (event.kind) {
    case 'strayed':
    case 'answered':
      return state;
    case 'pageSent':
    case 'timedOut':
    case 'closed':
      return { kind: 'closed', answer: state.answer };
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: ListenerState, event: ListenerEvent): ListenerState => {
  switch (state.kind) {
    case 'waiting':
      return fromWaiting(state, event);
    case 'answering':
      return fromAnswering(state, event);
    case 'closed':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: ListenerState): ListenerEffect => {
  switch (state.kind) {
    case 'waiting':
    case 'answering':
      return { kind: 'none' };
    case 'closed':
      return { kind: 'stop', answer: state.answer };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export type CallbackListener = {
  readonly redirectURI: string;
  /** Settles once: the first answer that carries the state, or the timeout. */
  readonly code: Promise<Answer>;
  /** Stops listening; safe to call more than once. */
  readonly close: () => void;
};

export const CALLBACK_PATH = '/callback';

const sameState = (got: string | null, expected: string): boolean => {
  if (got === null) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};

/** The state comes first, so an answer to another request is refused whatever else it says. */
export const parseCallback = (url: URL, expectedState: string): Result<string, CallbackError | StateMismatch> => {
  if (!sameState(url.searchParams.get('state'), expectedState)) return err({ kind: 'stateMismatch' });
  const denied = url.searchParams.get('error');
  if (denied !== null) return err({ kind: 'denied', error: denied });
  const code = url.searchParams.get('code') ?? '';
  return code === '' ? err({ kind: 'codeMissing' }) : ok(code);
};

const page = (title: string, line: string): string => `<!doctype html><meta charset="utf-8"><title>bot-2ch-memory</title><h1>${title}</h1><p>${line}</p>`;

const DONE_PAGE = page('ログインしました', 'bot-2ch-memory がログインを受け取りました。このタブは閉じてかまいません。');
const FAILED_PAGE = page('ログインできませんでした', 'bot-2ch-memory はこのログインを受け取りませんでした。ターミナルの表示を見てから、このタブを閉じてください。');

const STRAY_PAGE = page('このログインの応答ではありません', 'bot-2ch-memory はこの応答を使わず、ログインを待ち続けています。このタブは閉じてかまいません。');

const reply = (res: ServerResponse, status: number, body: string): void => {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end(body);
};

const startListening = (server: Server, port: number): Promise<Result<number, CallbackError>> =>
  new Promise((resolve) => {
    server.once('error', (e) => resolve(err({ kind: 'listen', message: `127.0.0.1: ${e.message}` })));
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? ok(address.port) : err({ kind: 'listen', message: '127.0.0.1: no port' }));
    });
  });

type Dispatch = (event: ListenerEvent) => void;

// Null for an answer that is not to this login.
const answerOf = (url: URL, expectedState: string): Answer | null => {
  const parsed = parseCallback(url, expectedState);
  if (parsed.ok) return parsed;
  return parsed.error.kind === 'stateMismatch' ? null : err(parsed.error);
};

const answerCallback = (url: URL, expectedState: string, res: ServerResponse, dispatch: Dispatch): void => {
  const answer = answerOf(url, expectedState);
  if (answer === null) {
    dispatch({ kind: 'strayed' });
    return reply(res, 400, STRAY_PAGE);
  }
  dispatch({ kind: 'answered', answer });
  // Told only once the page is out (or the browser left), so nothing that follows can cut the page.
  res.once('close', () => dispatch({ kind: 'pageSent' }));
  return reply(res, answer.ok ? 200 : 400, answer.ok ? DONE_PAGE : FAILED_PAGE);
};

const onRequest =
  (expectedState: string, dispatch: Dispatch) =>
  (req: IncomingMessage, res: ServerResponse): void => {
    // A target such as // is no URL, and a throw here would end the login.
    const url = fromThrowable(() => new URL(req.url ?? '/', 'http://127.0.0.1'), String);
    return url.ok && url.value.pathname === CALLBACK_PATH ? answerCallback(url.value, expectedState, res, dispatch) : reply(res, 404, '');
  };

const serve = (server: Server, redirectURI: string, expectedState: string, timeoutMS: number): CallbackListener => {
  let state: ListenerState = { kind: 'waiting' };
  let settle: (answer: Answer) => void = () => undefined;
  const code = new Promise<Answer>((resolve) => {
    settle = resolve;
  });
  const stop = (answer: Answer | null): void => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
    if (answer !== null) settle(answer);
  };
  const dispatch: Dispatch = (event) => {
    state = transition(state, event);
    const effect = fx(state);
    switch (effect.kind) {
      case 'none':
        return undefined;
      case 'stop':
        return stop(effect.answer);
      default: {
        const _exhaustive: never = effect;
        return _exhaustive;
      }
    }
  };
  const timer = setTimeout(() => dispatch({ kind: 'timedOut' }), timeoutMS);
  server.on('request', onRequest(expectedState, dispatch));
  return { redirectURI, code, close: () => dispatch({ kind: 'closed' }) };
};

/** Listens on a port the OS picks (the redirect URI names it); ends on the first callback answer with the state or after timeoutMS. */
export const listenForCallback = async (expectedState: string, timeoutMS: number, port = 0): Promise<Result<CallbackListener, CallbackError>> => {
  const server = createServer();
  const listening = await startListening(server, port);
  return listening.ok ? ok(serve(server, `http://127.0.0.1:${listening.value}${CALLBACK_PATH}`, expectedState, timeoutMS)) : listening;
};
