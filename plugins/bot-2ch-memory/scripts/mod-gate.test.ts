import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { approveIn, tempDir } from './hook.fixture.ts';
import { modGate, optionsEnv, type ModGateHost } from './mod-gate.ts';
import { joinPath } from './path.ts';
import type { ModPlatform } from './platform-mod.ts';
import { nodeFS } from './platform-node.ts';
import type { RunError, RunInit, RunOutput } from './platform.ts';
import { err, ok, type Result } from './result.ts';

type Run = { readonly argv: readonly string[]; readonly init: RunInit };

type Detected = {
  readonly vcs: string;
  readonly root: string;
  readonly mainRoot: string | null;
  readonly revision: string | null;
  readonly branch: string | null;
  readonly defaultBranch: string | null;
  readonly remote: string | null;
} | null;

type Setup = {
  readonly env?: Readonly<Record<string, string>>;
  readonly detected?: Detected;
  readonly dataDir?: string | undefined;
  readonly home?: string;
  /** The repository's root by default. */
  readonly sessionRoot?: string;
  readonly git?: Result<RunOutput, RunError>;
  readonly privateDirs?: ReadonlySet<string>;
};

const URL_OPTIONS = { url: 'https://bbs.example.com/' };

const gitRepo = (fields: Partial<NonNullable<Detected>> & { readonly root: string }): NonNullable<Detected> => ({
  vcs: 'git',
  mainRoot: null,
  revision: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  branch: 'trunk',
  defaultBranch: 'trunk',
  remote: 'https://github.com/owner/repo.git',
  ...fields,
});

describe('optionsEnv', () => {
  it('names each string option as the command hook read it', () => {
    expect(optionsEnv({ url: 'https://bbs.example.com', portal_url: 'https://portal.example.com/mcp', client_id: 'old' })).toEqual({
      CLAUDE_PLUGIN_OPTION_URL: 'https://bbs.example.com',
      CLAUDE_PLUGIN_OPTION_PORTAL_URL: 'https://portal.example.com/mcp',
      CLAUDE_PLUGIN_OPTION_CLIENT_ID: 'old',
    });
  });

  it('leaves out an option that is not a string', () => {
    expect(optionsEnv({ url: 1, board: true, name: undefined })).toEqual({});
  });
});

describe('modGate', () => {
  const dirs = { home: '', root: '', data: '' };
  beforeEach(() => {
    dirs.home = tempDir('bot2ch-home-');
    dirs.root = tempDir('bot2ch-repo-');
    dirs.data = tempDir('bot2ch-data-');
  });
  afterEach(() => {
    for (const dir of [dirs.home, dirs.root, dirs.data]) rmSync(dir, { recursive: true, force: true });
  });

  const placeMarkerAlone = (): void => writeFileSync(join(dirs.root, '.bot2ch-memory'), '');
  const placeMarker = (): void => {
    placeMarkerAlone();
    approveIn(dirs.data, dirs.root, 'github.com/owner/repo');
  };

  const writeConfigFile = (config: object): void => {
    mkdirSync(join(dirs.home, '.config', 'bot-2ch'), { recursive: true });
    writeFileSync(join(dirs.home, '.config', 'bot-2ch', 'memory.json'), JSON.stringify(config));
  };

  const setUp = (setup: Setup = {}) => {
    const runs: Run[] = [];
    const asked: string[] = [];
    const env = setup.env ?? {};
    const platform: ModPlatform = {
      fs: nodeFS,
      http: { fetch: async () => Promise.reject(new Error('no http in a gate')) },
      process: {
        run: async (argv, init) => {
          runs.push({ argv, init });
          return setup.git ?? ok({ exitCode: 1, stdout: '' });
        },
      },
      clock: { now: () => 1000 },
      env: { get: (name) => env[name] },
      home: setup.home ?? dirs.home,
      // Settles a tick late, as chmod does, so a check the gate does not wait for is missing from asked.
      privateDir: async (dir) => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        asked.push(dir);
        return (setup.privateDirs ?? new Set([dirs.data])).has(dir);
      },
    };
    const detectedAt: string[] = [];
    const host: ModGateHost = {
      session: { root: async () => setup.sessionRoot ?? dirs.root },
      vcs: {
        detect: async ({ path }) => {
          detectedAt.push(path);
          return setup.detected === undefined ? gitRepo({ root: dirs.root }) : setup.detected;
        },
      },
      process: { hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: 'dataDir' in setup ? setup.dataDir : dirs.data }) },
    };
    return { platform, host, runs, asked, detectedAt };
  };

  it('is off with no board URL in the options, the env or memory.json', async () => {
    placeMarker();
    const { host, platform } = setUp();
    expect(await modGate(host, platform, {})).toEqual({ kind: 'off' });
  });

  it('is off when BOT2CH_MEMORY_DISABLED=1, whatever the options say', async () => {
    placeMarker();
    const { host, platform } = setUp({ env: { BOT2CH_MEMORY_DISABLED: '1' } });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'off' });
  });

  it('records a project with its own marker, configured by the options', async () => {
    placeMarker();
    const { host, platform } = setUp();
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({
      kind: 'recorded',
      config: {
        url: 'https://bbs.example.com',
        portalURL: null,
        toolPrefix: 'bot2ch_',
        board: 'agent-memory',
        name: 'claude-code',
        summarizer: 'none',
        include: [],
        secret: null,
        legacyServiceToken: false,
      },
      agent: 'claude-code',
      key: 'github.com/owner/repo',
      root: dirs.root,
      dataDir: dirs.data,
    });
  });

  it('does not record on the marker alone', async () => {
    placeMarkerAlone();
    const { host, platform, asked } = setUp();
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'unapproved', key: 'github.com/owner/repo', dataDir: dirs.data });
    expect(asked).toEqual([dirs.data]);
  });

  it('does not record a session outside the approved root', async () => {
    placeMarker();
    const { host, platform } = setUp({ sessionRoot: dirs.home });
    expect((await modGate(host, platform, URL_OPTIONS)).kind).toBe('unapproved');
  });

  it('goes by no approval from a data dir not known to be private', async () => {
    placeMarkerAlone();
    const { host, platform } = setUp({ privateDirs: new Set() });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'insecureDir', dir: dirs.data });
    expect(readdirSync(dirs.data)).toEqual([]);
  });

  it('reads the board URL from memory.json when no option sets one', async () => {
    placeMarker();
    writeConfigFile({ url: 'https://file.example.com', board: 'notes' });
    const { host, platform } = setUp();
    const gate = await modGate(host, platform, {});
    expect(gate.kind === 'recorded' ? [gate.config.url, gate.config.board] : gate).toEqual(['https://file.example.com', 'notes']);
  });

  it('lets an option win over memory.json', async () => {
    placeMarker();
    writeConfigFile({ url: 'https://file.example.com' });
    const { host, platform } = setUp();
    const gate = await modGate(host, platform, URL_OPTIONS);
    expect(gate.kind === 'recorded' ? gate.config.url : gate).toBe('https://bbs.example.com');
  });

  it('still sees a 0.3.0 service token left in the options', async () => {
    placeMarker();
    const { host, platform } = setUp();
    const gate = await modGate(host, platform, { ...URL_OPTIONS, client_id: 'old' });
    expect(gate.kind === 'recorded' ? gate.config.legacyServiceToken : gate).toBe(true);
  });

  it('is off outside a git repository', async () => {
    placeMarker();
    const { host, platform, runs } = setUp({ detected: null });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'off' });
    expect(runs).toEqual([]);
  });

  it('keys a repository without origin by its root folder, as projectKey does', async () => {
    const { host, platform } = setUp({ detected: gitRepo({ root: '/work/my-tool', remote: null }) });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'notRecorded', key: 'my-tool' });
  });

  // $.session.repo() answers a worktree's main checkout; vcs.detect answers the worktree the session runs in.
  it('asks vcs.detect about the session root', async () => {
    placeMarker();
    const sessionRoot = join(dirs.root, 'packages');
    mkdirSync(sessionRoot);
    const { host, platform, detectedAt } = setUp({ sessionRoot });
    expect((await modGate(host, platform, URL_OPTIONS)).kind).toBe('recorded');
    expect(detectedAt).toEqual([sessionRoot]);
  });

  it('looks for the marker and runs git in a worktree, not in its main checkout', async () => {
    const main = tempDir('bot2ch-main-');
    try {
      writeFileSync(join(main, '.bot2ch-memory'), '');
      const { host, platform, runs } = setUp({ detected: gitRepo({ root: dirs.root, mainRoot: main }) });
      const before = await modGate(host, platform, URL_OPTIONS);
      placeMarker();
      const after = await modGate(host, platform, URL_OPTIONS);
      expect([before, after.kind, after.kind === 'recorded' ? [after.root, after.key] : null, runs.map((run) => run.argv.slice(0, 3))]).toEqual([
        { kind: 'notRecorded', key: 'github.com/owner/repo' },
        'recorded',
        [dirs.root, 'github.com/owner/repo'],
        [['git', '-C', dirs.root]],
      ]);
    } finally {
      rmSync(main, { recursive: true, force: true });
    }
  });

  it('records a detached HEAD as any other checkout', async () => {
    placeMarker();
    const { host, platform } = setUp({ detected: gitRepo({ root: dirs.root, branch: null }) });
    expect((await modGate(host, platform, URL_OPTIONS)).kind).toBe('recorded');
  });

  it('is off in a repository of another version control system', async () => {
    placeMarker();
    const { host, platform, runs } = setUp({ detected: gitRepo({ root: dirs.root, vcs: 'hg' }) });
    expect([await modGate(host, platform, URL_OPTIONS), runs]).toEqual([{ kind: 'off' }, []]);
  });

  it('runs git once, from the home directory, to see that the marker is untracked', async () => {
    placeMarker();
    const { host, platform, runs } = setUp({ env: { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '700' } });
    await modGate(host, platform, URL_OPTIONS);
    expect(runs.map((run) => [run.argv.slice(0, 3), run.argv.slice(-5), run.init.cwd, run.init.timeoutMS])).toEqual([
      [['git', '-C', dirs.root], ['--icase-pathspecs', 'ls-files', '--error-unmatch', '--', '.bot2ch-memory'], dirs.home, 700],
    ]);
  });

  // Without a home there is no directory known to be outside the repository to start git in.
  it('does not know, and starts no git, without a home directory', async () => {
    placeMarker();
    const { host, platform, runs } = setUp({ home: '' });
    expect([await modGate(host, platform, URL_OPTIONS), runs]).toEqual([{ kind: 'unknown', reason: 'no home directory to run git from' }, []]);
  });

  it('gives git the caller deadline when the env sets none', async () => {
    placeMarker();
    const { host, platform, runs } = setUp();
    await modGate(host, platform, URL_OPTIONS, { gitTimeoutMS: 5000 });
    expect(runs.map((run) => run.init.timeoutMS)).toEqual([5000]);
  });

  // The flush must end inside the time $.session.waitUntil gives it, whatever the env asks for.
  it('keeps git under the cap it is given, even when the env asks for longer', async () => {
    placeMarker();
    const { host, platform, runs } = setUp({ env: { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' } });
    await modGate(host, platform, URL_OPTIONS, { gitTimeoutMS: 5000, gitCapMS: 3000 });
    await modGate(host, platform, URL_OPTIONS, { gitTimeoutMS: 5000, gitCapMS: 30_000 });
    expect(runs.map((run) => run.init.timeoutMS)).toEqual([3000, 20_000]);
  });

  it('does not record a repository without the marker file, and asks git nothing', async () => {
    const { host, platform, runs } = setUp();
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'notRecorded', key: 'github.com/owner/repo' });
    expect(runs).toEqual([]);
  });

  it('does not record a marker file in another case, which a case-insensitive disk would also answer to', async () => {
    writeFileSync(join(dirs.root, '.Bot2ch-Memory'), '');
    const { host, platform, runs } = setUp();
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'notRecorded', key: 'github.com/owner/repo' });
    expect(runs).toEqual([]);
  });

  it('does not know, and records nothing, when git cannot drop an inherited repository variable', async () => {
    placeMarker();
    const { host, platform } = setUp({ git: err({ kind: 'failed', message: 'GIT_DIR is set and a mod cannot drop it from git' }) });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'unknown', reason: 'GIT_DIR is set and a mod cannot drop it from git' });
  });

  it('does not record a marker the repository tracks', async () => {
    placeMarker();
    const { host, platform } = setUp({ git: ok({ exitCode: 0, stdout: '.bot2ch-memory\n' }) });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'notRecorded', key: 'github.com/owner/repo' });
  });

  it('does not record when git answers with an error exit', async () => {
    placeMarker();
    const { host, platform } = setUp({ git: ok({ exitCode: 128, stdout: '' }) });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'notRecorded', key: 'github.com/owner/repo' });
  });

  it('does not know when git cannot run, so a flush leaves the spool alone', async () => {
    placeMarker();
    const { host, platform } = setUp({ git: err({ kind: 'timeout' }) });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'unknown', reason: 'timed out: git --icase-pathspecs ls-files --error-unmatch -- .bot2ch-memory' });
  });

  const INCLUDED = { ...URL_OPTIONS, include: 'github.com/owner/*' };

  it('records an approved project the include globs name, without asking git', async () => {
    approveIn(dirs.data, dirs.root, 'github.com/owner/repo');
    const { host, platform, runs } = setUp();
    const gate = await modGate(host, platform, INCLUDED);
    expect([gate.kind, runs]).toEqual(['recorded', []]);
  });

  it('does not record on the include globs alone', async () => {
    const { host, platform, asked } = setUp();
    expect(await modGate(host, platform, INCLUDED)).toEqual({ kind: 'unapproved', key: 'github.com/owner/repo', dataDir: dirs.data });
    expect(asked).toEqual([dirs.data]);
  });

  it('asks again for an included project in another folder, or under another name', async () => {
    approveIn(dirs.data, dirs.home, 'github.com/owner/repo');
    const { host, platform } = setUp();
    expect((await modGate(host, platform, INCLUDED)).kind).toBe('unapproved');
    approveIn(dirs.data, dirs.root, 'github.com/owner/other');
    expect((await modGate(host, platform, INCLUDED)).kind).toBe('unapproved');
  });

  it('records an approved included repository without origin, by its folder name', async () => {
    const name = dirs.root.replace(/.*[\\/]/, '');
    approveIn(dirs.data, dirs.root, name);
    const { host, platform } = setUp({ detected: gitRepo({ root: dirs.root, remote: null }) });
    expect(await modGate(host, platform, { ...URL_OPTIONS, include: name })).toMatchObject({ kind: 'recorded', key: name });
  });

  it('records nothing into a data dir not known to be private', async () => {
    placeMarker();
    const { host, platform } = setUp({ privateDirs: new Set() });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'insecureDir', dir: dirs.data });
  });

  it('is off when the host names no data dir', async () => {
    placeMarker();
    const { host, platform } = setUp({ dataDir: undefined });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'off' });
  });

  it('makes the data dir and an existing auth dir private, and never asks for a project it does not record', async () => {
    placeMarker();
    const authDir = joinPath(dirs.home, '.config', 'bot-2ch', 'auth');
    mkdirSync(authDir, { recursive: true });
    const recorded = setUp();
    await modGate(recorded.host, recorded.platform, URL_OPTIONS);
    // Read at once: the gate must have waited for both checks before it answered.
    const askedOnAnswer = [...recorded.asked];
    const unmarked = setUp({ git: ok({ exitCode: 0, stdout: '' }) });
    await modGate(unmarked.host, unmarked.platform, URL_OPTIONS);
    expect([askedOnAnswer, unmarked.asked]).toEqual([[dirs.data, authDir], []]);
  });

  it('leaves a missing auth dir alone: the mod never makes one', async () => {
    placeMarker();
    const { host, platform, asked } = setUp();
    await modGate(host, platform, URL_OPTIONS);
    expect(asked).toEqual([dirs.data]);
  });
});
