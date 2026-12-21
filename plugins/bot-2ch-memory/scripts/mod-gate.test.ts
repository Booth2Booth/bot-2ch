import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { tempDir } from './hook.fixture.ts';
import { modGate, optionsEnv, type ModGateHost } from './mod-gate.ts';
import type { ModPlatform } from './platform-mod.ts';
import { nodeFS } from './platform-node.ts';
import type { RunError, RunInit, RunOutput } from './platform.ts';
import { err, ok, type Result } from './result.ts';

type Run = { readonly argv: readonly string[]; readonly init: RunInit };

type Repo = { readonly root: string; readonly remote: string | null } | null;

type Setup = {
  readonly env?: Readonly<Record<string, string>>;
  readonly repo?: Repo;
  readonly dataDir?: string | undefined;
  readonly git?: Result<RunOutput, RunError>;
  readonly privateDirs?: ReadonlySet<string>;
};

const URL_OPTIONS = { url: 'https://bbs.example.com/' };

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

  const placeMarker = (): void => writeFileSync(join(dirs.root, '.bot2ch-memory'), '');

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
      home: dirs.home,
      // Settles a tick late, as chmod does, so a check the gate does not wait for is missing from asked.
      privateDir: async (dir) => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        asked.push(dir);
        return (setup.privateDirs ?? new Set([dirs.data])).has(dir);
      },
    };
    const host: ModGateHost = {
      session: { repo: async () => (setup.repo === undefined ? { root: dirs.root, remote: 'git@github.com:owner/repo.git' } : setup.repo) },
      process: { hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: 'dataDir' in setup ? setup.dataDir : dirs.data }) },
    };
    return { platform, host, runs, asked };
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
    const { host, platform, runs } = setUp({ repo: null });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'off' });
    expect(runs).toEqual([]);
  });

  it('keys a repository without origin by its root folder, as projectKey does', async () => {
    const { host, platform } = setUp({ repo: { root: '/work/my-tool', remote: null } });
    expect(await modGate(host, platform, URL_OPTIONS)).toEqual({ kind: 'notRecorded', key: 'my-tool' });
  });

  it('runs git once, in the root, to see that the marker is untracked', async () => {
    placeMarker();
    const { host, platform, runs } = setUp({ env: { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '700' } });
    await modGate(host, platform, URL_OPTIONS);
    expect(runs.map((run) => [run.argv, run.init.cwd, run.init.timeoutMS])).toEqual([[['git', '--icase-pathspecs', 'ls-files', '--error-unmatch', '--', '.bot2ch-memory'], dirs.root, 700]]);
  });

  it('gives git the caller deadline when the env sets none', async () => {
    placeMarker();
    const { host, platform, runs } = setUp();
    await modGate(host, platform, URL_OPTIONS, { gitTimeoutMS: 5000 });
    expect(runs.map((run) => run.init.timeoutMS)).toEqual([5000]);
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

  it('records a project the include globs name, without asking git', async () => {
    const { host, platform, runs } = setUp();
    const gate = await modGate(host, platform, { ...URL_OPTIONS, include: 'github.com/owner/*' });
    expect([gate.kind, runs]).toEqual(['recorded', []]);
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
    const authDir = join(dirs.home, '.config', 'bot-2ch', 'auth');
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
