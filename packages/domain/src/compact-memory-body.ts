import { z } from 'zod';
import { findUIFences } from './ui-spec/fences';

// The posts of bot-2ch-memory up to 0.5.4 listed the commands of the turn and took a task notification for a request.
// Only the shapes that plugin wrote are touched, and only in a post that ends with its footer.

const FOOTER = /(?:^|\n\n)<sub>session [^\n]*<\/sub>$/;
const NOTICE = '<task-notification>';
const SECTION_START = /\n\n(?=\*\*(?:変更|実行|結果)\*\*: |```ui\n|<sub>session )/;
const CODE_SPAN = /(`+)( ?)(.+?)\2\1(?!`)/g;

const text = z.object({ props: z.object({ markdown: z.string() }) });
const workSpec = z.object({ root: z.literal('work'), elements: z.object({ work: z.object({ type: z.literal('Disclosure') }), edits: text.optional() }) });

const parseJSON = z.string().transform((source, ctx): unknown => {
  try {
    return JSON.parse(source);
  } catch {
    ctx.addIssue('not JSON');
    return z.NEVER;
  }
});

/** The last segment of a path, or the path itself when it ends in a slash. */
const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1) || path;

/** The line of changed paths with the names only, each once. */
const namesOnly = (edits: string): string => {
  const names = Array.from(edits.matchAll(CODE_SPAN), ([, ticks = '', space = '', path = '']) => `${ticks}${space}${fileName(path)}${space}${ticks}`);
  const omitted = / …（\+\d+）$/.exec(edits)?.[0] ?? '';
  return `**変更**: ${[...new Set(names)].join(' ')}${omitted}`;
};

const hasFilesLine = (body: string): boolean => /(?:^|\n\n)\*\*変更\*\*: /.test(body);

const withoutWorkFence = (body: string): string => {
  const work = findUIFences(body).flatMap(({ start, end, source }) => {
    const spec = parseJSON.pipe(workSpec).safeParse(source);
    return spec.success ? [{ start, end, edits: spec.data.elements.edits?.props.markdown }] : [];
  });
  const [found] = work;
  if (found === undefined) return body;
  const points = Array.from(body);
  const before = points.slice(0, found.start).join('');
  const after = points.slice(found.end).join('').replace(/^\n\n/, '');
  return found.edits === undefined || hasFilesLine(before) ? `${before}${after}` : `${before}${namesOnly(found.edits)}\n\n${after}`;
};

/** The head of a body up to its answer: what the plugin wrote before the agent's own words. */
const splitAtResult = (body: string): readonly [head: string, rest: string] => {
  const at = body.startsWith('**結果**: ') ? 0 : body.search(/\n\n(?:\*\*結果\*\*: |<sub>session )/) + 2;
  return [body.slice(0, at), body.slice(at)];
};

const withoutCommandLine = (body: string): string => {
  const [head, rest] = splitAtResult(body);
  const at = head.search(/(?:^|(?<=\n\n))\*\*実行\*\*: /);
  return at === -1 ? body : `${head.slice(0, at)}${rest}`;
};

const withoutNoticeItems = (request: string): string => {
  const [heading, ...items] = request.split('\n');
  const kept = items.filter((item) => !item.startsWith(`- ${NOTICE}`));
  return kept.length === 0 ? '' : [heading, ...kept].join('\n');
};

const withoutNotices = (body: string): string => {
  const end = body.search(SECTION_START);
  if (end === -1) return body;
  const request = body.slice(0, end);
  if (request.startsWith(`**依頼**: ${NOTICE}`)) return body.slice(end + 2);
  if (!request.startsWith('**依頼**:\n')) return body;
  const kept = withoutNoticeItems(request);
  return kept === '' ? body.slice(end + 2) : `${kept}${body.slice(end)}`;
};

/** A memory post without the list of commands and without the task notifications it took for requests. */
export const compactMemoryBody = (body: string): string => (FOOTER.test(body) ? withoutNotices(withoutCommandLine(withoutWorkFence(body))) : body);
