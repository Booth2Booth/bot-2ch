import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runApproveCommand, type ApproveDeps } from './approve-command.ts';
import { encodeKey } from './approve-key.ts';
import { gitIn, makeRepo, REPO_KEY, tempDir } from './hook.fixture.ts';
import { modGate, type ModGateHost } from './mod-gate.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';
import { failingFS } from './platform.fixture.ts';
import { unapprovedNotice } from './recall.ts';
import { loadGate, type Gate } from './runtime.ts';

const USAGE = 'bot-2ch-memory: 使い方: プロジェクトのフォルダで node approve.ts --data-dir <フォルダ> --key=<名前>（セッションの始めに表示されたコマンドをそのまま使ってください）';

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

const argvFor = (key: string): readonly string[] => ['--data-dir', dirs.data, `--key=${encodeKey(key)}`];

const run = async (fields: Partial<ApproveDeps> = {}, answer = 'y') => {
  const printed: string[] = [];
  const asked: string[] = [];
  const code = await runApproveCommand({
    fs: nodeFS,
    run: createNodeProcess().run,
    now: Date.now,
    home: dirs.home,
    cwd: dirs.repo,
    argv: argvFor(REPO_KEY),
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

  it.each([
    [[]],
    [['--data-dir']],
    [['--key=k']],
    [['--data-dir', '', '--key=k']],
    [['--data-dir', 'relative/dir', '--key=k']],
    [['--data-dir', '/d']],
    [['--data-dir', '/d', '--key=']],
    [['--data-dir', '/d', '--key=%']],
    [['--data-dir', '/d', '--key=k', 'extra']],
    [['--yes', '--data-dir', '/d', '--key=k']],
  ])('prints the usage for %j', async (argv) => {
    expect(await run({ argv })).toEqual({ code: 1, printed: [USAGE], asked: [] });
  });

  it('says so when the project is approved already', async () => {
    await run();
    expect(await run()).toEqual({ code: 0, printed: [`bot-2ch-memory: ${REPO_KEY} は承認済みです`], asked: [] });
  });

  it('asks again when the project of the folder is another one', async () => {
    await run();
    gitIn(dirs.repo, ['remote', 'set-url', 'origin', 'git@example.com:o/other.git']);
    expect((await run({ argv: argvFor('example.com/o/other') })).asked).toHaveLength(1);
    expect(approvals()).toEqual([{ root: dirs.repo, key: 'example.com/o/other' }]);
  });

  it('approves the root from a folder below it', async () => {
    expect((await run({ cwd: join(dirs.repo, 'src') })).code).toBe(0);
    expect(approvals()).toEqual(nowApproved());
  });

  const UNMARKED = '  注意: git が追跡していない .bot2ch-memory が、git の root にありません。設定 include に当たるか、あとで .bot2ch-memory を置くと記録します';

  it('says what still opts in a project without its own marker, and approves it on a yes', async () => {
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    expect(await run()).toEqual({
      code: 0,
      printed: [
        'bot-2ch-memory: このプロジェクトのターンを板に記録します',
        `  フォルダ: ${dirs.repo}`,
        `  キー: ${REPO_KEY}`,
        UNMARKED,
        'bot-2ch-memory: 承認しました。設定 include に当たるか、あとで .bot2ch-memory を置くと、次のセッションから記録します',
      ],
      asked: ['記録してよいですか？ [y/N] '],
    });
    expect(approvals()).toEqual(nowApproved());
    expect(await run()).toEqual({ code: 0, printed: [`bot-2ch-memory: ${REPO_KEY} は承認済みです`, UNMARKED], asked: [] });
  });

  it('says the same of a marker the repository tracks', async () => {
    gitIn(dirs.repo, ['add', '-f', '.bot2ch-memory']);
    expect((await run()).printed).toContain(UNMARKED);
  });

  it('approves a folder outside git by its real path and its name', async () => {
    const folder = join(dirs.home, 'notes');
    mkdirSync(folder);
    expect((await run({ cwd: folder, argv: argvFor('notes') })).code).toBe(0);
    expect(approvals()).toEqual([{ root: realpathSync.native(folder), key: 'notes' }]);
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

  it.each([
    ['a control character', 'h/\u001b[2Jk'],
    ['a bidi control', 'h/\u202ek'],
    ['a length past what is shown', 'k'.repeat(1025)],
  ])('refuses a key with %s, which it cannot show as it is', async (_name, key) => {
    const { code, printed, asked } = await run({ argv: argvFor(key) });
    expect([code, printed, asked, approvals()]).toEqual([1, ['bot-2ch-memory: フォルダか名前に、そのまま表示できない文字があるか、長すぎるので承認できません'], [], null]);
  });

  it.runIf(process.platform !== 'win32')('refuses a folder it cannot show as it is', async () => {
    const odd = join(dirs.home, 'a\u001b[2Jb');
    renameSync(dirs.repo, odd);
    const { code, asked } = await run({ cwd: odd });
    expect([code, asked, approvals()]).toEqual([1, [], null]);
  });

  it('spells out a key whose characters can look like others', async () => {
    const { printed } = await run({ argv: argvFor('h/a\u200bb') });
    expect(printed[2]).toBe('  キー: h/a\u200bb（h/a%E2%80%8Bb）');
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

// Claude Code names the project by its remote as configured, the push URL first; git (Codex) by the fetch URL with insteadOf applied.
describe('approving the project the session named', () => {
  const URL_ENV = { BOT2CH_URL: 'https://bbs.example.com' };
  const PUSHED = 'git@example.com:me/fork.git';
  const io = () => ({ run: createNodeProcess().run, fs: nodeFS, now: Date.now, outside: dirs.home });

  const claudeCode = async (remote: string): Promise<Gate> => {
    const host: ModGateHost = {
      session: { root: async () => dirs.repo },
      vcs: { detect: async () => ({ vcs: 'git', root: dirs.repo, mainRoot: null, revision: null, branch: null, defaultBranch: null, remote }) },
      process: { hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: dirs.data }) },
    };
    const platform = {
      fs: nodeFS,
      http: { fetch: async () => Promise.reject(new Error('no http in a gate')) },
      process: createNodeProcess(),
      clock: { now: Date.now },
      env: { get: () => undefined },
      home: dirs.home,
      privateDir: async () => true,
    };
    return modGate(host, platform, { url: URL_ENV.BOT2CH_URL }, { gitTimeoutMS: 20_000 });
  };
  const codex = async (): Promise<Gate> => loadGate(io(), { ...URL_ENV, PLUGIN_ROOT: '/p', PLUGIN_DATA: dirs.data }, dirs.home, dirs.repo, undefined, { gitTimeoutMS: 20_000 });

  // What the person runs: the arguments of the command in the notice, as a shell splits them.
  const argvOf = (gate: Gate): readonly string[] => {
    if (gate.kind !== 'unapproved') throw new Error(`the gate is ${gate.kind}`);
    const command = /`node "[^"]*" (.*)` を実行/.exec(unapprovedNotice(gate.key, '/approve.ts', gate.dataDir))?.[1] ?? '';
    return Array.from(command.matchAll(/(?:[^\s"]|"[^"]*")+/g), ([word]) => word.replaceAll('"', ''));
  };

  const differing: readonly (readonly [string, string, string, () => void])[] = [
    ['a push URL of its own', PUSHED, 'example.com/me/fork', () => gitIn(dirs.repo, ['remote', 'set-url', '--push', 'origin', PUSHED])],
    [
      'an insteadOf shorthand',
      'ex:o/r.git',
      'ex/o/r',
      () => {
        gitIn(dirs.repo, ['config', 'url.git@example.com:.insteadOf', 'ex:']);
        gitIn(dirs.repo, ['remote', 'set-url', 'origin', 'ex:o/r.git']);
      },
    ],
  ];

  it.each(differing)('opens Claude Code after one approval with %s, and shows both names', async (_name, remote, key, configure) => {
    configure();
    const before = await claudeCode(remote);
    expect(before).toMatchObject({ kind: 'unapproved', key });
    const { code, printed } = await run({ argv: argvOf(before) });
    expect([code, printed[2], printed[3]]).toEqual([
      0,
      `  キー: ${key}`,
      `  注意: git で読んだ origin の名前は ${REPO_KEY} です。push 先や insteadOf の設定で違うことがあります。承認するのは上のキーだけです`,
    ]);
    expect(await claudeCode(remote)).toMatchObject({ kind: 'recorded', key });
    // The approval is for that name alone.
    expect(await codex()).toMatchObject({ kind: 'unapproved', key: REPO_KEY });
  });

  it.each(differing)('opens Codex after one approval with %s', async (_name, remote, _key, configure) => {
    configure();
    const { code, printed } = await run({ argv: argvOf(await codex()) });
    expect([code, printed]).toEqual([0, expect.not.arrayContaining([expect.stringContaining('注意')])]);
    expect(await codex()).toMatchObject({ kind: 'recorded', key: REPO_KEY });
    expect(await claudeCode(remote)).toMatchObject({ kind: 'unapproved' });
  });

  it.each(differing)('approves again over an approval of the other name, with %s', async (_name, remote, key, configure) => {
    configure();
    await run({ argv: argvFor(REPO_KEY) });
    const { asked } = await run({ argv: argvOf(await claudeCode(remote)) });
    expect(asked).toHaveLength(1);
    expect(await claudeCode(remote)).toMatchObject({ kind: 'recorded', key });
    expect(approvals()).toEqual([{ root: dirs.repo, key }]);
  });

  it('opens Codex for an included project after the command of its notice, and for its marker added later', async () => {
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    const included = async (): Promise<Gate> =>
      loadGate(io(), { ...URL_ENV, BOT2CH_MEMORY_INCLUDE: 'example.com/o/*', PLUGIN_ROOT: '/p', PLUGIN_DATA: dirs.data }, dirs.home, dirs.repo, undefined, { gitTimeoutMS: 20_000 });
    expect((await run({ argv: argvOf(await included()) })).code).toBe(0);
    expect(await included()).toMatchObject({ kind: 'recorded', key: REPO_KEY });
    // The approval alone opts nothing in.
    expect(await codex()).toMatchObject({ kind: 'notRecorded' });
    writeFileSync(join(dirs.repo, '.bot2ch-memory'), '');
    expect(await codex()).toMatchObject({ kind: 'recorded', key: REPO_KEY });
  });
});
