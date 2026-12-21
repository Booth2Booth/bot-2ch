import { redact } from './redact.ts';

import { formatCheckout, parseCheckout, type Checkout } from './checkout.ts';
import type { Agent } from './config.ts';
import { tildeHome, type SpoolEvent } from './events.ts';

/** Who produced a batch: recorded in its spool, so a batch another session flushes still names its own session. */
export type SessionMeta = {
  readonly sessionID: string;
  readonly agent: Agent;
  readonly model: string | null;
};

export type DigestMeta = SessionMeta & { readonly home: string };

/** A turn's post in parts, so a summary can replace the prose and leave the folded work and the footer as they are. */
export type Digest = {
  /** 依頼 and 結果, shown unfolded; null when the turn has neither. */
  readonly prose: string | null;
  /** Every section as plain Markdown, for the summarizer. */
  readonly material: string;
  /** The changed files' names, unfolded so a search finds them; null when nothing was edited. */
  readonly files: string | null;
  /** 変更 and 実行 as a ui fence holding a Disclosure; null when the turn has neither. */
  readonly work: string | null;
  readonly footer: string;
};

const MAX_PATHS = 20;
const MAX_COMMANDS = 10;
const RESULT_LIMIT = 1500;
const SHORT_LAST = 200;
// Codex ids are UUIDv7 (time first), so only the tail tells apart sessions started close together.
const SESSION_TAIL = 8;
// The board rejects a post whose ui Text is longer.
const TEXT_LIMIT = 4000;

const unique = (values: readonly string[]): readonly string[] => [...new Set(values)];

const lastText = (events: readonly SpoolEvent[]): string | null => events.reduce<string | null>((acc, event) => (event.kind === 'last' ? event.text : acc), null);

export const isEmptyTurn = (events: readonly SpoolEvent[]): boolean => {
  const hasWork = events.some((e) => e.kind === 'prompt' || e.kind === 'edit' || e.kind === 'command');
  return !hasWork && (lastText(events)?.length ?? 0) < SHORT_LAST;
};

const codeSpan = (text: string): string => {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  if (longestRun === 0) return `\`${text}\``;
  const fence = '`'.repeat(longestRun + 1);
  return `${fence} ${text} ${fence}`;
};

const codeList = (items: readonly string[], shown: number): string => {
  const rest = items.length - shown;
  return [...items.slice(0, shown).map(codeSpan), ...(rest > 0 ? [`…（+${rest}）`] : [])].join(' ');
};

const collapse = (text: string): string => text.replace(/\s*\n\s*/g, ' ');

const requestSection = (prompts: readonly string[]): string | null => {
  const [only, ...others] = prompts;
  if (only === undefined) return null;
  if (others.length === 0) return `**依頼**: ${only}`;
  return `**依頼**:\n${prompts.map((p) => `- ${collapse(p)}`).join('\n')}`;
};

/** Shows as many of the first `max` items as fit in a ui Text, and counts the rest. */
const listSection = (heading: string, items: readonly string[], max: number): string => {
  const section = (shown: number): string => `**${heading}**: ${codeList(items, shown)}`;
  const counts = Array.from({ length: Math.min(max, items.length) + 1 }, (_, shown) => shown);
  return section(counts.findLast((shown) => Array.from(section(shown)).length <= TEXT_LIMIT) ?? 0);
};

/** The last segment of a path, or the path itself when it ends in a slash. */
const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1) || path;

const filesLine = (paths: readonly string[]): string | null => (paths.length === 0 ? null : listSection('変更', unique(paths.map(fileName)), MAX_PATHS));

type WorkSection = { readonly id: string; readonly heading: string; readonly items: readonly string[]; readonly markdown: string };

const workSection = (id: string, heading: string, items: readonly string[], max: number): readonly WorkSection[] =>
  items.length === 0 ? [] : [{ id, heading, items, markdown: listSection(heading, items, max) }];

const textElement = (section: WorkSection): readonly [string, unknown] => [section.id, { type: 'Text', props: { markdown: section.markdown } }];

const workFence = (sections: readonly WorkSection[]): string | null => {
  if (sections.length === 0) return null;
  const summary = sections.map((section) => `${section.heading} ${section.items.length} 件`).join(' · ');
  const disclosure = { type: 'Disclosure', props: { summary }, children: sections.map((section) => section.id) };
  const spec = { root: 'work', elements: { work: disclosure, ...Object.fromEntries(sections.map(textElement)) } };
  return ['```ui', JSON.stringify(spec), '```'].join('\n');
};

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

// A backtick fence's info string cannot hold a backtick; a tilde fence's can.
const opens = (line: string): string | null => {
  const marker = FENCE_OPEN.exec(line)?.[1];
  if (marker === undefined) return null;
  return marker[0] === '`' && line.trimStart().slice(marker.length).includes('`') ? null : marker;
};

const closes = (open: string, line: string): boolean => {
  const marker = FENCE_CLOSE.exec(line)?.[1];
  return marker !== undefined && marker[0] === open[0] && marker.length >= open.length;
};

const nextFence = (open: string | null, line: string): string | null => {
  if (open === null) return opens(line);
  return closes(open, line) ? null : open;
};

/** Closes a fenced code block the text leaves open, so what follows it is not read as code. */
export const closeOpenFence = (text: string): string => {
  const open = text.split(/\r\n|\n|\r/).reduce(nextFence, null);
  return open === null ? text : `${text}\n${open}`;
};

const pick = <K extends SpoolEvent['kind']>(events: readonly SpoolEvent[], kind: K): readonly Extract<SpoolEvent, { kind: K }>[] =>
  events.filter((e): e is Extract<SpoolEvent, { kind: K }> => e.kind === kind);

const present = (sections: readonly (string | null)[]): readonly string[] => sections.filter((s): s is string => s !== null);

// A turn starts at each prompt; events before the first prompt form a turn of their own.
const turnsOf = (events: readonly SpoolEvent[]): readonly (readonly SpoolEvent[])[] => {
  const starts = events.flatMap((e, i) => (e.kind === 'prompt' || i === 0 ? [i] : []));
  return starts.map((start, n) => events.slice(start, starts[n + 1]));
};

// A label needs every turn to have recorded the same checkout; any gap or disagreement names none, so recall shows the post everywhere.
const turnCheckout = (turn: readonly SpoolEvent[]): string | undefined => {
  const [only, ...others] = unique(pick(turn, 'checkout').map(formatCheckout));
  return others.length === 0 ? only : undefined;
};

const batchCheckout = (events: readonly SpoolEvent[]): Checkout | null => {
  const [first, ...rest] = turnsOf(events).map(turnCheckout);
  return first === undefined || rest.some((label) => label !== first) ? null : parseCheckout(first);
};

const footer = (meta: DigestMeta, checkout: Checkout | null): string => {
  const segments = [`session ${meta.sessionID.slice(-SESSION_TAIL)}`, meta.agent, meta.model ?? 'unknown', ...(checkout === null ? [] : [formatCheckout(checkout)])];
  return `<sub>${segments.join(' · ')}</sub>`;
};

// Each string is cleaned before it is placed: redacting the JSON of the fence could eat its quotes.
export const digestOf = (events: readonly SpoolEvent[], meta: DigestMeta): Digest | null => {
  if (isEmptyTurn(events)) return null;
  const clean = (text: string): string => tildeHome(redact(text), meta.home);
  const last = lastText(events);
  const request = requestSection(pick(events, 'prompt').map((e) => clean(e.text)));
  const result = last === null || last === '' ? null : `**結果**: ${clean(last.slice(0, RESULT_LIMIT))}`;
  const paths = unique(pick(events, 'edit').map((e) => clean(e.path)));
  const work = [...workSection('edits', '変更', paths, MAX_PATHS), ...workSection('commands', '実行', unique(pick(events, 'command').map((e) => clean(e.command))), MAX_COMMANDS)];
  const prose = present([request, result]);
  return {
    prose: prose.length === 0 ? null : closeOpenFence(prose.join('\n\n')),
    material: present([request, ...work.map((section) => section.markdown), result]).join('\n\n'),
    files: filesLine(paths),
    work: workFence(work),
    footer: clean(footer(meta, batchCheckout(events))),
  };
};

export const bodyOf = (digest: Digest, prose: string | null): string => present([prose, digest.files, digest.work, digest.footer]).join('\n\n');

export const renderDigest = (events: readonly SpoolEvent[], meta: DigestMeta): string | null => {
  const digest = digestOf(events, meta);
  return digest === null ? null : bodyOf(digest, digest.prose);
};
