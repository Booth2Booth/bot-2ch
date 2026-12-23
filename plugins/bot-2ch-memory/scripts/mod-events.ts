import { isSHA } from './checkout.ts';
import { editedPathOf, FILE_EDIT_TOOLS, lastEventOf, promptEventOf, toolEventsFor, type Place, type SpoolEvent } from './events.ts';
import type { VcsCheckout } from './platform-mod.ts';

/** The part of a `prompt.submit` input the spool reads. */
export type ModPrompt = { readonly text: string; readonly isMeta?: true; readonly command?: unknown };

/** A `tool.call` input: the tool's name beside its arguments, laid flat. */
export type ModToolCall = { readonly tool: string } & Readonly<Record<string, unknown>>;

/** The part of a `turn.complete` input the spool reads. */
export type ModTurn = { readonly answer: string; readonly agentId?: string; readonly usage?: { readonly model: string } };

/** What a main-loop turn adds to the spool, and the model for its meta line. */
export type TurnRecord = { readonly events: readonly SpoolEvent[]; readonly model: string | null };

/** Where the session runs; realPaths holds the symlinks resolved ahead, as a mod has no synchronous realpath. */
export const placeOf = (root: string, home: string, realPaths: Readonly<Record<string, string>>): Place => {
  const resolved: ReadonlyMap<string, string> = new Map(Object.entries(realPaths));
  return { root, home, realPath: (path) => resolved.get(path) ?? path };
};

// isMeta is text the person did not type; a slash command is not a request either. promptEventOf drops task notifications, which carry no isMeta.
export const promptEventsOf = (e: ModPrompt, place: Place): readonly SpoolEvent[] => {
  if (e.isMeta === true || e.command !== undefined) return [];
  return [promptEventOf(e.text, place) ?? []].flat();
};

export const toolCallEventsOf = (e: ModToolCall, place: Place): readonly SpoolEvent[] => toolEventsFor(e.tool, e, place);

/** The file an edit tool call names, to resolve before the call is placed; null for any other call. */
export const editPathOf = (e: ModToolCall): string | null => (FILE_EDIT_TOOLS.has(e.tool) ? (editedPathOf(e) ?? null) : null);

// A subagent's turn ends inside the main one, whose tool calls already hold the subagent's.
export const turnRecordOf = (e: ModTurn, place: Place): TurnRecord | null => {
  if (e.agentId !== undefined) return null;
  return { events: [lastEventOf(e.answer, place) ?? []].flat(), model: e.usage?.model ?? null };
};

/** The turn's branch and commit from `$.vcs.detect`, which starts no git; nothing when it names no git commit. */
export const checkoutEventsOf = (detected: VcsCheckout | null): readonly SpoolEvent[] => {
  if (detected?.vcs !== 'git' || detected.revision === null || !isSHA(detected.revision)) return [];
  return [{ kind: 'checkout', branch: detected.branch, sha: detected.revision }];
};
