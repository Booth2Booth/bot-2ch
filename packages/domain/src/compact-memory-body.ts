import { Result } from 'neverthrow';
import { z } from 'zod';
import { findUIFences } from './ui-spec/fences';

// The posts of bot-2ch-memory up to 0.5.4 listed the commands of the turn and took a task notification for a request.
// Only the shapes that plugin wrote are touched, and only in a post that ends with its footer.

const FOOTER = /(?:^|\n\n)<sub>session [^\n]*<\/sub>$/;
const ONLY_FOOTER = /^\n\n<sub>session [^\n]*<\/sub>$/;
const NOTICE = '<task-notification>';
const NOTICE_END = '</task-notification>';
// The line of commands as the plugin wrote it: code spans, then how many were left out.
const COMMAND_LINE = /(?:^|(?<=\n\n))\*\*実行\*\*:(?: (`+)(?!`)(?:(?!(?<!`)\1(?!`))[\s\S])+(?<!`)\1(?!`))+(?: …（\+\d+）)?\n\n$/;
const SECTION_START = /\n\n(?=\*\*(?:変更|実行|結果)\*\*: |```ui\n|<sub>session )/;
const CODE_SPAN = /(`+)( ?)(.+?)\2\1(?!`)/g;
// The folders of a path in a code span; a path that ends in a slash keeps its own name.
const FOLDERS = /(`+ ?).*\/(?=[^` ])/;

const text = z.object({ props: z.object({ markdown: z.string() }) });
const workSpec = z.object({ root: z.literal('work'), elements: z.object({ work: z.object({ type: z.literal('Disclosure') }), edits: text.optional() }) });

const parseJSON = Result.fromThrowable((source: string): unknown => JSON.parse(source));

/** The line of changed paths with the names only, each once. */
const namesOnly = (edits: string): string => {
  const names = Array.from(edits.matchAll(CODE_SPAN), ([span]) => span.replace(FOLDERS, '$1'));
  const omitted = / …（\+\d+）$/.exec(edits)?.[0] ?? '';
  return `**変更**: ${[...new Set(names)].join(' ')}${omitted}`;
};

const hasFilesLine = (body: string): boolean => /(?:^|\n\n)\*\*変更\*\*: /.test(body);

/** The work fence the plugin wrote stands right in front of the footer; any other is a quote. */
const withoutWorkFence = (body: string): string => {
  const points = Array.from(body);
  const last = findUIFences(body).at(-1);
  if (last === undefined) return body;
  const after = points.slice(last.end).join('');
  const spec = workSpec.safeParse(parseJSON(last.source).unwrapOr(null));
  if (!spec.success || !ONLY_FOOTER.test(after)) return body;
  const before = points.slice(0, last.start).join('');
  const edits = spec.data.elements.edits?.props.markdown;
  const files = edits === undefined || hasFilesLine(before) ? '' : `${namesOnly(edits)}\n\n`;
  return `${before}${files}${after.slice(2)}`;
};

/** The head of a body up to its answer: what the plugin wrote before the agent's own words. */
const splitAtResult = (body: string): readonly [head: string, rest: string] => {
  const at = body.startsWith('**結果**: ') ? 0 : body.search(/\n\n(?:\*\*結果\*\*: |<sub>session )/) + 2;
  return [body.slice(0, at), body.slice(at)];
};

const withoutCommandLine = (body: string): string => {
  const [head, rest] = splitAtResult(body);
  return `${head.replace(COMMAND_LINE, '')}${rest}`;
};

/** What is left of a text once the notifications it starts with are gone; nothing when one was cut short. */
const afterNotices = (text: string): string => {
  if (!text.startsWith(NOTICE)) return text;
  const end = text.indexOf(NOTICE_END);
  return end === -1 ? '' : afterNotices(text.slice(end + NOTICE_END.length).trim());
};

const withoutNoticeItems = (request: string): string => {
  const [heading, ...items] = request.split('\n');
  const kept = items.flatMap((item) => {
    if (!item.startsWith(`- ${NOTICE}`)) return [item];
    const said = afterNotices(item.slice('- '.length));
    return said === '' ? [] : [`- ${said}`];
  });
  return kept.length === 0 ? '' : [heading, ...kept].join('\n');
};

const withoutNotice = (request: string): string => {
  if (request.startsWith('**依頼**:\n')) return withoutNoticeItems(request);
  if (!request.startsWith(`**依頼**: ${NOTICE}`)) return request;
  const said = afterNotices(request.slice('**依頼**: '.length));
  return said === '' ? '' : `**依頼**: ${said}`;
};

/** Only the first section can be a request: the others start with the marker they were split at. */
const withoutNotices = (body: string): string =>
  body
    .split(SECTION_START)
    .map(withoutNotice)
    .filter((section) => section !== '')
    .join('\n\n');

/** A memory post without the list of commands and without the task notifications it took for requests. */
export const compactMemoryBody = (body: string): string => {
  if (!FOOTER.test(body)) return body;
  const unfenced = withoutWorkFence(body);
  // A post with the fence never had the unfolded line, so one found there is a quote.
  return withoutNotices(unfenced === body ? withoutCommandLine(body) : unfenced);
};
