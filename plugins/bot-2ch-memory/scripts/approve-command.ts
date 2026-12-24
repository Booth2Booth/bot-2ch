import { parseArgs } from 'node:util';

import { approve, isApproved, realRootOf } from './approvals.ts';
import { decodeKey, encodeKey } from './approve-key.ts';
import { isAbsolutePath } from './path.ts';
import type { PlatformFS, RunProcess } from './platform.ts';
import { readProject, type Project } from './project.ts';
import { fromThrowable } from './result.ts';
import { terminalText } from './terminal-text.ts';

/** print and ask write to the terminal the person sits at; isTerminal is whether there is one. */
export type ApproveDeps = {
  readonly fs: PlatformFS;
  readonly run: RunProcess;
  readonly now: () => number;
  readonly home: string;
  readonly cwd: string;
  readonly argv: readonly string[];
  readonly isTerminal: boolean;
  readonly ask: (question: string) => Promise<string>;
  readonly print: (line: string) => void;
};

const GIT_TIMEOUT_MS = 15_000;
const MAX_TOLD_CHARS = 1024;

const USAGE = '使い方: プロジェクトのフォルダで node approve.ts --data-dir <フォルダ> --key=<名前>（セッションの始めに表示されたコマンドをそのまま使ってください）';
const NO_TERMINAL = '端末がないので承認できません。自分のターミナルで実行してください';
const UNMARKED = '  注意: git が追跡していない .bot2ch-memory が、git の root にありません。設定 include に当たるか、あとで .bot2ch-memory を置くと記録します';
const NOT_SHOWABLE = 'フォルダか名前に、そのまま表示できない文字があるか、長すぎるので承認できません';
const OUTSIDE = 'git の root がこのフォルダの外にあるので承認できません';

const YES = /^\s*y(?:es)?\s*$/i;

const say = (deps: ApproveDeps, message: string): void => deps.print(`bot-2ch-memory: ${message}`);

const fail = (deps: ApproveDeps, message: string): number => {
  say(deps, message);
  return 1;
};

// The root, the key and git's errors carry text the repository chose.
const told = (text: string): string => terminalText(text, MAX_TOLD_CHARS);

/** What the notice's command names: the data dir, and the key that session checked. */
type Request = { readonly dataDir: string; readonly key: string };

const requestOf = (argv: readonly string[]): Request | null => {
  const parsed = fromThrowable(() => parseArgs({ args: [...argv], options: { 'data-dir': { type: 'string' }, key: { type: 'string' } }, strict: true }), String);
  if (!parsed.ok) return null;
  const { 'data-dir': dataDir, key: encoded } = parsed.value.values;
  const key = encoded === undefined ? null : decodeKey(encoded);
  return dataDir === undefined || !isAbsolutePath(dataDir) || key === null ? null : { dataDir, key };
};

// Spelled out when it holds more than plain characters: some look like others, some like nothing.
const keyLineOf = (key: string): string => {
  const encoded = encodeKey(key);
  return `  キー: ${key}${encoded === key ? '' : `（${encoded}）`}`;
};

const noteOf = (gitKey: string): string => `  注意: git で読んだ origin の名前は ${told(gitKey)} です。push 先や insteadOf の設定で違うことがあります。承認するのは上のキーだけです`;

const confirm = async (deps: ApproveDeps, { dataDir, key }: Request, root: string, { key: gitKey, hasMarker }: Project): Promise<number> => {
  say(deps, 'このプロジェクトのターンを板に記録します');
  deps.print(`  フォルダ: ${root}`);
  deps.print(keyLineOf(key));
  if (gitKey !== key) deps.print(noteOf(gitKey));
  if (!hasMarker) deps.print(UNMARKED);
  if (!YES.test(await deps.ask('記録してよいですか？ [y/N] '))) return fail(deps, '承認しませんでした');
  const approved = await approve(deps.fs, dataDir, { root, key });
  if (!approved.ok) return fail(deps, `承認を書けませんでした（${approved.error.code ?? 'unknown'}）`);
  say(deps, `承認しました。${hasMarker ? '' : '設定 include に当たるか、あとで .bot2ch-memory を置くと、'}次のセッションから記録します`);
  return 0;
};

// The key is the caller's, not git's: Claude Code reads the remote as configured, push URL first, and git answers otherwise.
// No marker is no refusal: include, or a marker added later, can opt the project in; an approval alone opts nothing in.
const approveHere = async (deps: ApproveDeps, request: Request): Promise<number> => {
  const project = await readProject({ run: deps.run, fs: deps.fs, now: deps.now, outside: deps.home }, deps.cwd, GIT_TIMEOUT_MS);
  if (!project.ok) return fail(deps, `git でプロジェクトを読めませんでした（${told(project.error.message)}）`);
  const place = { cwd: deps.cwd, root: project.value.root, key: request.key };
  const realRoot = await realRootOf(deps.fs, place);
  if (realRoot === null) return fail(deps, OUTSIDE);
  // The person agrees to what is on the screen, so what is stored must be just that.
  if (told(realRoot) !== realRoot || told(request.key) !== request.key) return fail(deps, NOT_SHOWABLE);
  if (!(await isApproved(deps.fs, request.dataDir, place))) return confirm(deps, request, realRoot, project.value);
  say(deps, `${request.key} は承認済みです`);
  if (!project.value.hasMarker) deps.print(UNMARKED);
  return 0;
};

/** Asks the person at the terminal whether the project of the current folder may be recorded; the exit code comes back. */
export const runApproveCommand = async (deps: ApproveDeps): Promise<number> => {
  const request = requestOf(deps.argv);
  if (request === null) return fail(deps, USAGE);
  return deps.isTerminal ? approveHere(deps, request) : fail(deps, NO_TERMINAL);
};
