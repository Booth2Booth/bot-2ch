import { logText } from './log-text';

/** Characters kept of a method, a tool name or an author name. */
const MAX_FIELD_CHARS = 64;

/** Messages of a batch that the line describes; the rest are only counted. */
const MAX_MESSAGES = 10;

/** The trip secret after `#` must never reach a log (design spec §8.3): the name is cut on its own, so the mask stays. */
export const maskAuthor = (author: string): string => {
  const hash = author.indexOf('#');
  return hash === -1 ? logText(author, MAX_FIELD_CHARS) : `${logText(author.slice(0, hash), MAX_FIELD_CHARS)}#***`;
};

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } => typeof value === 'object' && value !== null && !Array.isArray(value);

const summarizeMessage = (message: unknown): string => {
  if (!isRecord(message) || typeof message['method'] !== 'string') return '';
  const params = isRecord(message['params']) ? message['params'] : {};
  const args = isRecord(params['arguments']) ? params['arguments'] : {};
  const tool = typeof params['name'] === 'string' ? logText(params['name'], MAX_FIELD_CHARS) : undefined;
  const author = typeof args['author'] === 'string' ? `author=${maskAuthor(args['author'])}` : undefined;
  return [logText(message['method'], MAX_FIELD_CHARS), tool, author].filter((part) => part !== undefined).join(' ');
};

const summarizeBatch = (messages: readonly unknown[]): string => {
  const shown = messages.slice(0, MAX_MESSAGES).map(summarizeMessage);
  const rest = messages.length - shown.length;
  return [...shown, ...(rest === 0 ? [] : [`+${rest} more`])].join('; ');
};

/** One log line for a JSON-RPC body: method, tool name and the masked author only (never the body). */
export const summarizeMcpRequest = (body: unknown): string => (Array.isArray(body) ? summarizeBatch(body) : summarizeMessage(body));
