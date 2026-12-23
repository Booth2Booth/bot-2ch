import type { MiddlewareHandler } from 'hono';
import { logText } from './log-text';
import { summarizeMcpRequest } from './mask-author';

/** Characters kept of the HTTP method and of the path. */
const MAX_METHOD_CHARS = 64;
const MAX_PATH_CHARS = 200;

/** Bodies above this are not parsed for the log line (they may be near the bodyLimit). */
const SUMMARY_MAX_BYTES = 262_144;

const parseJSON = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const shouldSummarize = (request: Request): boolean => {
  const length = Number(request.headers.get('content-length') ?? Number.NaN);
  return request.method === 'POST' && new URL(request.url).pathname === '/mcp' && length > 0 && length <= SUMMARY_MAX_BYTES;
};

export type RequestLogOptions = {
  /** Rewrites the logged path, e.g. to keep a share token out of the log. */
  readonly maskPath?: (pathname: string) => string;
  /** Reads the body of POST /mcp for the tool and the masked author. Off: no body is ever read for the log. */
  readonly summarizeMCP?: boolean;
};

const describeRequest = async (request: Request, { maskPath, summarizeMCP }: Required<RequestLogOptions>): Promise<string> => {
  const head = `${logText(request.method, MAX_METHOD_CHARS)} ${logText(maskPath(new URL(request.url).pathname), MAX_PATH_CHARS)}`;
  if (!summarizeMCP || !shouldSummarize(request)) return head;
  const summary = summarizeMcpRequest(parseJSON(await request.clone().text()));
  return summary === '' ? head : `${head} ${summary}`;
};

const keepPath = (pathname: string): string => pathname;

/** Request log whose MCP line carries the tool and the masked author, never the body or the trip secret. */
export const requestLog =
  (print: (line: string) => void, { maskPath = keepPath, summarizeMCP = false }: RequestLogOptions = {}): MiddlewareHandler =>
  async (c, next) => {
    const started = Date.now();
    const line = await describeRequest(c.req.raw, { maskPath, summarizeMCP });
    await next();
    print(`${line} -> ${c.res.status} ${Date.now() - started}ms`);
  };
