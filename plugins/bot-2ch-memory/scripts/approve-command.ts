import { parseArgs } from 'node:util';

import { approve, isApproved, realRootOf } from './approvals.ts';
import { isAbsolutePath } from './path.ts';
import type { PlatformFS, RunProcess } from './platform.ts';
import { readProject } from './project.ts';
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

const USAGE = '使い方: プロジェクトのフォルダで node approve.ts --data-dir <セッションの始めに表示されたフォルダ>';
const NO_TERMINAL = '端末がないので承認できません。自分のターミナルで実行してください';
const NO_MARKER = 'このフォルダの git の root に、git が追跡していない .bot2ch-memory がありません。置いてから、もう一度実行してください';
const OUTSIDE = 'git の root がこのフォルダの外にあるので承認できません';

const YES = /^\s*y(?:es)?\s*$/i;

const say = (deps: ApproveDeps, message: string): void => deps.print(`bot-2ch-memory: ${message}`);

const fail = (deps: ApproveDeps, message: string): number => {
  say(deps, message);
  return 1;
};

// The root, the key and git's errors carry text the repository chose.
const told = (text: string): string => terminalText(text, MAX_TOLD_CHARS);

const dataDirOf = (argv: readonly string[]): string | null => {
  const parsed = fromThrowable(() => parseArgs({ args: [...argv], options: { 'data-dir': { type: 'string' } }, strict: true }), String);
  const dataDir = parsed.ok ? parsed.value.values['data-dir'] : undefined;
  return dataDir !== undefined && isAbsolutePath(dataDir) ? dataDir : null;
};

const confirm = async (deps: ApproveDeps, dataDir: string, root: string, key: string): Promise<number> => {
  say(deps, 'このプロジェクトのターンを板に記録します');
  deps.print(`  フォルダ: ${told(root)}`);
  deps.print(`  キー: ${told(key)}`);
  if (!YES.test(await deps.ask('記録してよいですか？ [y/N] '))) return fail(deps, '承認しませんでした');
  const approved = await approve(deps.fs, dataDir, { root, key });
  if (!approved.ok) return fail(deps, `承認を書けませんでした（${approved.error.code ?? 'unknown'}）`);
  say(deps, '承認しました。次のセッションから記録します');
  return 0;
};

const approveHere = async (deps: ApproveDeps, dataDir: string): Promise<number> => {
  const project = await readProject({ run: deps.run, fs: deps.fs, now: deps.now, outside: deps.home }, deps.cwd, GIT_TIMEOUT_MS);
  if (!project.ok) return fail(deps, `git でプロジェクトを読めませんでした（${told(project.error.message)}）`);
  const { key, root, hasMarker } = project.value;
  if (!hasMarker) return fail(deps, NO_MARKER);
  const place = { cwd: deps.cwd, root, key };
  const realRoot = await realRootOf(deps.fs, place);
  if (realRoot === null) return fail(deps, OUTSIDE);
  if (!(await isApproved(deps.fs, dataDir, place))) return confirm(deps, dataDir, realRoot, key);
  say(deps, `${told(key)} は承認済みです`);
  return 0;
};

/** Asks the person at the terminal whether the project of the current folder may be recorded; the exit code comes back. */
export const runApproveCommand = async (deps: ApproveDeps): Promise<number> => {
  const dataDir = dataDirOf(deps.argv);
  if (dataDir === null) return fail(deps, USAGE);
  return deps.isTerminal ? approveHere(deps, dataDir) : fail(deps, NO_TERMINAL);
};
