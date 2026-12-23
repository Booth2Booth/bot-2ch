import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runApproveCommand, type ApproveDeps } from './approve-command.ts';
import { gitIn, makeRepo, REPO_KEY, tempDir } from './hook.fixture.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';
import { failingFS } from './platform.fixture.ts';

const USAGE = 'bot-2ch-memory: 使い方: プロジェクトのフォルダで node approve.ts --data-dir <セッションの始めに表示されたフォルダ>';

const dirs = { data: '', repo: '', home: '' };
beforeEach(() => {
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) vi.stubEnv(name, undefined);
  dirs.data = tempDir('bot2ch-data-');
  dirs.home = tempDir('bot2ch-home-');
  dirs.repo = makeRepo(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of Object.values(dirs)) rmSync(dir, { recursive: true, force: true });
});

const run = async (fields: Partial<ApproveDeps> = {}, answer = 'y') => {
  const printed: string[] = [];
  const asked: string[] = [];
  const code = await runApproveCommand({
    fs: nodeFS,
    run: createNodeProcess().run,
    now: Date.now,
    home: dirs.home,
    cwd: dirs.repo,
    argv: ['--data-dir', dirs.data],
    isTerminal: true,
    ask: async (question) => {
      asked.push(question);
      return answer;
    },
    print: (line) => printed.push(line),
    ...fields,
  });
  return { code, printed, asked };
};
const approvals = (): unknown => (existsSync(join(dirs.data, 'approvals.json')) ? Reflect.get(JSON.parse(readFileSync(join(dirs.data, 'approvals.json'), 'utf8')), 'projects') : null);
const nowApproved = (): unknown => [{ root: dirs.repo, key: REPO_KEY }];

describe('runApproveCommand', () => {
  it.each(['y', 'Y', 'yes', ' YES '])('shows the root and the key, and approves on %j', async (answer) => {
    expect(await run({}, answer)).toEqual({
      code: 0,
      printed: ['bot-2ch-memory: このプロジェクトのターンを板に記録します', `  フォルダ: ${dirs.repo}`, `  キー: ${REPO_KEY}`, 'bot-2ch-memory: 承認しました。次のセッションから記録します'],
      asked: ['記録してよいですか？ [y/N] '],
    });
    expect(approvals()).toEqual(nowApproved());
  });

  it.each(['', 'n', 'no', 'nay', 'yep', 'はい'])('approves nothing on %j', async (answer) => {
    const { code, printed } = await run({}, answer);
    expect([code, printed.at(-1), approvals()]).toEqual([1, 'bot-2ch-memory: 承認しませんでした', []]);
  });

  it('refuses without a terminal, asking nothing', async () => {
    const { code, printed, asked } = await run({ isTerminal: false });
    expect([code, printed, asked, approvals()]).toEqual([1, ['bot-2ch-memory: 端末がないので承認できません。自分のターミナルで実行してください'], [], null]);
  });

  it.each([[[]], [['--data-dir']], [['--data-dir', '']], [['--data-dir', 'relative/dir']], [['--data-dir', '/d', 'extra']], [['--yes', '--data-dir', '/d']]])(
    'prints the usage for %j',
    async (argv) => {
      expect(await run({ argv })).toEqual({ code: 1, printed: [USAGE], asked: [] });
    },
  );

  it('says so when the project is approved already', async () => {
    await run();
    expect(await run()).toEqual({ code: 0, printed: [`bot-2ch-memory: ${REPO_KEY} は承認済みです`], asked: [] });
  });

  it('asks again when the project of the folder is another one', async () => {
    await run();
    gitIn(dirs.repo, ['remote', 'set-url', 'origin', 'git@example.com:o/other.git']);
    expect((await run()).asked).toHaveLength(1);
    expect(approvals()).toEqual([{ root: dirs.repo, key: 'example.com/o/other' }]);
  });

  it('approves the root from a folder below it', async () => {
    expect((await run({ cwd: join(dirs.repo, 'src') })).code).toBe(0);
    expect(approvals()).toEqual(nowApproved());
  });

  it('refuses a project without its own marker', async () => {
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    expect(await run()).toEqual({
      code: 1,
      printed: ['bot-2ch-memory: このフォルダの git の root に、git が追跡していない .bot2ch-memory がありません。置いてから、もう一度実行してください'],
      asked: [],
    });
  });

  it('refuses a repository whose work tree is another folder', async () => {
    const elsewhere = makeRepo(false);
    try {
      gitIn(elsewhere, ['config', 'core.worktree', dirs.repo]);
      const { code, printed, asked } = await run({ cwd: elsewhere });
      expect([code, printed, asked]).toEqual([1, ['bot-2ch-memory: git の root がこのフォルダの外にあるので承認できません'], []]);
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('says why git could not answer', async () => {
    const { code, printed } = await run({ run: async () => ({ ok: false, error: { kind: 'failed', message: 'no\u001b[2J git' } }) });
    expect([code, printed]).toEqual([1, ['bot-2ch-memory: git でプロジェクトを読めませんでした（no[2J git）']]);
  });

  it('prints a key without its control characters, and cut', async () => {
    const key = `h/\u202e${'k'.repeat(5000)}`;
    writeFileSync(join(dirs.repo, '.git', 'config'), `[remote "origin"]\n\turl = https://${key}\n`);
    const { printed } = await run();
    expect(printed[2]).toMatch(/^ {2}キー: h\/k+…$/);
    expect(printed[2]?.length).toBeLessThan(1100);
  });

  it('says so when the approval cannot be written', async () => {
    const { code, printed } = await run({ fs: failingFS('rename', 'EACCES') });
    expect([code, printed.at(-1)]).toEqual([1, 'bot-2ch-memory: 承認を書けませんでした（EACCES）']);
  });

  it('says unknown for a write error without a code', async () => {
    const { printed } = await run({ fs: { ...nodeFS, rename: async () => Promise.reject(new Error('no code')) } });
    expect(printed.at(-1)).toBe('bot-2ch-memory: 承認を書けませんでした（unknown）');
  });
});
