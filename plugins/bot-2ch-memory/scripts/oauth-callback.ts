import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { err, ok, type Result } from './result.ts';

/** The code is a secret: no error and no page carries it. */
export type CallbackError =
  | { readonly kind: 'stateMismatch' }
  | { readonly kind: 'denied'; readonly error: string }
  | { readonly kind: 'codeMissing' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'listen'; readonly message: string };

export type CallbackListener = {
  readonly redirectURI: string;
  /** Settles once: the first answer on the callback path, or the timeout. */
  readonly code: Promise<Result<string, CallbackError>>;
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
export const parseCallback = (url: URL, expectedState: string): Result<string, CallbackError> => {
  if (!sameState(url.searchParams.get('state'), expectedState)) return err({ kind: 'stateMismatch' });
  const denied = url.searchParams.get('error');
  if (denied !== null) return err({ kind: 'denied', error: denied });
  const code = url.searchParams.get('code') ?? '';
  return code === '' ? err({ kind: 'codeMissing' }) : ok(code);
};

const page = (title: string, line: string): string => `<!doctype html><meta charset="utf-8"><title>bot-2ch-memory</title><h1>${title}</h1><p>${line}</p>`;

const DONE_PAGE = page('ログインしました', 'bot-2ch-memory がログインを受け取りました。このタブは閉じてかまいません。');
const FAILED_PAGE = page('ログインできませんでした', 'bot-2ch-memory はこのログインを受け取りませんでした。ターミナルの表示を見てから、このタブを閉じてください。');

const answer = (res: ServerResponse, status: number, body: string): void => {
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

type Settle = (result: Result<string, CallbackError>) => void;

const onRequest =
  (expectedState: string, settle: Settle, close: () => void) =>
  (req: IncomingMessage, res: ServerResponse): void => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== CALLBACK_PATH) return answer(res, 404, '');
    const result = parseCallback(url, expectedState);
    // Settled only once the page is out (or the browser left), so no caller's close() can cut the page.
    res.once('close', () => {
      close();
      settle(result);
    });
    return answer(res, result.ok ? 200 : 400, result.ok ? DONE_PAGE : FAILED_PAGE);
  };

const serve = (server: Server, redirectURI: string, expectedState: string, timeoutMS: number): CallbackListener => {
  let resolveCode: Settle = () => undefined;
  const code = new Promise<Result<string, CallbackError>>((resolve) => {
    resolveCode = resolve;
  });
  const close = (): void => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  };
  const timer = setTimeout(() => {
    resolveCode(err({ kind: 'timeout' }));
    close();
  }, timeoutMS);
  server.on(
    'request',
    onRequest(expectedState, (result) => resolveCode(result), close),
  );
  return { redirectURI, code, close };
};

/** Listens on a port the OS picks (the redirect URI names it); ends on the first callback answer or after timeoutMS. */
export const listenForCallback = async (expectedState: string, timeoutMS: number, port = 0): Promise<Result<CallbackListener, CallbackError>> => {
  const server = createServer();
  const listening = await startListening(server, port);
  return listening.ok ? ok(serve(server, `http://127.0.0.1:${listening.value}${CALLBACK_PATH}`, expectedState, timeoutMS)) : listening;
};
