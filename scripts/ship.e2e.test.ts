import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { passReceipt } from './lib/ship';

const repoPath = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
const TSX = repoPath('node_modules/.bin/tsx');
const SOON = { timeout: 25_000 };
const SLOW = 90_000;

// Stands in for pnpm: logs each gate with the receipt it was given, and can hold the push gate open (until the fixture is gone) or fail it.
const FAKE_PNPM = `#!/bin/sh
gate=$(basename -- "$3" .ts)
echo "$NAME $gate \${GATE_PASSED:-unchecked}" >> "$LOG"
if [ -n "$HOLD" ] && [ "$gate" = "$HOLD" ]; then while [ -f "$LOG" ] && [ ! -f "$RELEASE" ]; do sleep 0.05; done; fi
[ -z "$FAIL" ] || [ "$gate" != "$FAIL" ]
`;

type Fixture = { readonly root: string; readonly remote: string; readonly log: string; readonly release: string; readonly a: string; readonly b: string };
type Run = { readonly name: string; readonly cwd: string; readonly args?: readonly string[]; readonly env?: Readonly<Record<string, string>> };
type Finished = { readonly code: number | null; readonly output: string };

const OURS = ['GATE_SKIP', 'MUTATOR_SKIP', 'GATE_PASSED', 'GATE_BASE', 'MUTATOR_BASE'];

/** Git's own variables would point the fixture at this repository when the test runs inside a hook. */
const cleanEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !OURS.includes(key)));

const git = (cwd: string, ...args: readonly string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: cleanEnv(), stdio: 'pipe' }).trim();

const commit = (cwd: string, message: string): void => {
  git(cwd, 'commit', '--quiet', '--no-verify', '--allow-empty', '-m', message);
};

const createFixture = (): Fixture => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ship-')));
  const [remote, a, b, hooks, bin] = [join(root, 'remote.git'), join(root, 'a'), join(root, 'b'), join(root, 'hooks'), join(root, 'bin')];
  git(root, 'init', '--quiet', '--bare', '-b', 'main', remote);
  git(root, 'init', '--quiet', '-b', 'main', a);
  writeFileSync(join(a, 'mutator.config.json'), JSON.stringify({ include: ['src/**'] }));
  mkdirSync(join(a, 'specs'));
  writeFileSync(join(a, 'specs/.keep'), '');
  git(a, 'add', '-A');
  commit(a, 'first');
  git(a, 'remote', 'add', 'origin', remote);
  git(a, 'push', '--quiet', 'origin', 'main');
  git(a, 'worktree', 'add', '--quiet', '-b', 'feat/b', b);
  git(a, 'switch', '--quiet', '-c', 'feat/a');
  mkdirSync(hooks);
  mkdirSync(bin);
  copyFileSync(repoPath('.husky/pre-push'), join(hooks, 'pre-push.husky'));
  writeFileSync(join(hooks, 'pre-push'), `#!/bin/sh\nexec sh -e "${join(hooks, 'pre-push.husky')}" "$@"\n`);
  writeFileSync(join(bin, 'pnpm'), FAKE_PNPM);
  chmodSync(join(hooks, 'pre-push'), 0o755);
  chmodSync(join(bin, 'pnpm'), 0o755);
  git(a, 'config', 'core.hooksPath', hooks);
  return { root, remote, log: join(root, 'log'), release: join(root, 'release'), a, b };
};

const logged = (fixture: Fixture): readonly string[] => (existsSync(fixture.log) ? readFileSync(fixture.log, 'utf8').trim().split('\n') : []);
const remoteSha = (fixture: Fixture, branch: string): string => git(fixture.remote, 'for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`);
const sha = (cwd: string, ref = 'HEAD'): string => git(cwd, 'rev-parse', ref);
const forkPoint = (cwd: string): string => git(cwd, 'merge-base', 'origin/main', 'HEAD');

const running = new Set<Promise<Finished>>();

const start = (fixture: Fixture, script: string, run: Run) => {
  const child = spawn(TSX, [repoPath(script), ...(run.args ?? [])], {
    cwd: run.cwd,
    env: { ...cleanEnv(), PATH: `${join(fixture.root, 'bin')}:${process.env['PATH'] ?? ''}`, NAME: run.name, LOG: fixture.log, RELEASE: fixture.release, HOLD: '', FAIL: '', ...run.env },
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stdin.end();
  const finished = new Promise<Finished>((resolve) => {
    child.on('close', (code) => resolve({ code, output }));
  });
  running.add(finished);
  return { finished, output: () => output, pid: child.pid ?? 0 };
};

const ship = (fixture: Fixture, run: Run) => start(fixture, 'scripts/ship.ts', run);

const checkedOnce = (name: string, receipt: string): readonly string[] => [
  `${name} push-gate unchecked`,
  `${name} pre-push-mutate unchecked`,
  `${name} push-gate ${receipt}`,
  `${name} pre-push-mutate ${receipt}`,
];

describe('pnpm ship', () => {
  let fixture: Fixture;
  beforeEach(() => {
    fixture = createFixture();
  });
  afterEach(async () => {
    writeFileSync(fixture.release, '');
    await Promise.all(running);
    running.clear();
    rmSync(fixture.root, { recursive: true, force: true });
  });

  it('runs both gates, then pushes the branch with a receipt for the hook', async () => {
    commit(fixture.a, 'a');
    expect(await ship(fixture, { name: 'a', cwd: fixture.a }).finished).toMatchObject({ code: 0 });
    expect(remoteSha(fixture, 'feat/a')).toBe(sha(fixture.a));
    expect(logged(fixture)).toEqual(checkedOnce('a', passReceipt(sha(fixture.a), forkPoint(fixture.a))));
  });

  it('pushes to the branch it is given', async () => {
    commit(fixture.a, 'a');
    expect(await ship(fixture, { name: 'a', cwd: fixture.a, args: ['main'] }).finished).toMatchObject({ code: 0 });
    expect(remoteSha(fixture, 'main')).toBe(sha(fixture.a));
  });

  it.each(['push-gate', 'pre-push-mutate'])('pushes nothing when %s fails', async (gate) => {
    commit(fixture.a, 'a');
    expect(await ship(fixture, { name: 'a', cwd: fixture.a, env: { FAIL: gate } }).finished).toMatchObject({ code: 1 });
    expect(remoteSha(fixture, 'feat/a')).toBe('');
    expect(logged(fixture).at(-1)).toBe(`a ${gate} unchecked`);
  });

  it('sets the upstream only when the remote branch has the name of this one', async () => {
    commit(fixture.a, 'a');
    await ship(fixture, { name: 'a', cwd: fixture.a }).finished;
    expect(git(fixture.a, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/feat/a');
    await ship(fixture, { name: 'a', cwd: fixture.a, args: ['main'] }).finished;
    expect(git(fixture.a, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/feat/a');
  });

  it.each([[['origin', 'main']], [['--help']], [['a..b']], [['@{-1}']]])('refuses the arguments %j before anything runs', async (args) => {
    commit(fixture.a, 'a');
    const { code, output } = await ship(fixture, { name: 'a', cwd: fixture.a, args }).finished;
    expect(code).toBe(1);
    expect(output).toContain('usage: pnpm ship [branch]');
    expect(logged(fixture)).toEqual([]);
    expect(git(fixture.remote, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main');
  });

  it.each<{ what: string; change: (cwd: string) => void }>([
    { what: 'HEAD moved', change: (cwd) => commit(cwd, 'wip') },
    { what: 'another branch was checked out', change: (cwd) => git(cwd, 'switch', '--quiet', '-c', 'wip') },
    { what: 'a file changed', change: (cwd) => writeFileSync(join(cwd, 'mutator.config.json'), '{}') },
  ])('pushes nothing when $what while the gates ran', async ({ change }) => {
    commit(fixture.a, 'a');
    const run = ship(fixture, { name: 'a', cwd: fixture.a, args: ['main'], env: { HOLD: 'push-gate' } });
    await expect.poll(() => logged(fixture), SOON).toContain('a push-gate unchecked');
    const before = remoteSha(fixture, 'main');
    change(fixture.a);
    writeFileSync(fixture.release, '');
    const { code, output } = await run.finished;
    expect(code).toBe(1);
    expect(output).toContain('changed while the gates ran');
    expect(remoteSha(fixture, 'main')).toBe(before);
  });

  it('keeps its receipt when only origin/main moved while the gates ran', async () => {
    commit(fixture.a, 'a');
    commit(fixture.b, 'b');
    const receipt = passReceipt(sha(fixture.a), forkPoint(fixture.a));
    const run = ship(fixture, { name: 'a', cwd: fixture.a, env: { HOLD: 'push-gate' } });
    await expect.poll(() => logged(fixture), SOON).toContain('a push-gate unchecked');
    git(fixture.b, '-c', 'core.hooksPath=/dev/null', 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
    writeFileSync(fixture.release, '');
    expect(await run.finished).toMatchObject({ code: 0 });
    expect(logged(fixture).at(-1)).toBe(`a pre-push-mutate ${receipt}`);
    expect(passReceipt(sha(fixture.a), forkPoint(fixture.a))).toBe(receipt);
  });

  it('pushes nothing after the process that started it was killed', async () => {
    commit(fixture.a, 'a');
    const run = ship(fixture, { name: 'a', cwd: fixture.a, env: { HOLD: 'push-gate' } });
    await expect.poll(() => logged(fixture), SOON).toContain('a push-gate unchecked');
    process.kill(run.pid, 'SIGKILL');
    writeFileSync(fixture.release, '');
    // The orphaned rest still holds the output open, so `finished` settles only once it has ended too.
    const { output } = await run.finished;
    expect(output).toContain('was stopped');
    expect(remoteSha(fixture, 'feat/a')).toBe('');
  });

  it('stops before the gates when there are uncommitted changes', async () => {
    writeFileSync(join(fixture.a, 'new.txt'), '');
    const { code, output } = await ship(fixture, { name: 'a', cwd: fixture.a }).finished;
    expect(code).toBe(1);
    expect(output).toContain('Commit');
    expect(logged(fixture)).toEqual([]);
  });

  it(
    'pushes nothing when it was killed while waiting for its turn',
    async () => {
      commit(fixture.a, 'a');
      commit(fixture.b, 'b');
      const first = ship(fixture, { name: 'a', cwd: fixture.a, env: { HOLD: 'push-gate' } });
      await expect.poll(() => logged(fixture), SOON).toContain('a push-gate unchecked');
      const second = ship(fixture, { name: 'b', cwd: fixture.b });
      await expect.poll(second.output, SOON).toContain('waiting');
      process.kill(second.pid, 'SIGKILL');
      writeFileSync(fixture.release, '');
      await first.finished;
      const { output } = await second.finished;
      expect(output).toContain('was stopped');
      expect(logged(fixture).filter((line) => line.startsWith('b '))).toEqual([]);
      expect(remoteSha(fixture, 'feat/b')).toBe('');
    },
    SLOW,
  );

  it(
    'checks the second ship only after the first one reached the remote, and stops it there when main moved',
    async () => {
      commit(fixture.a, 'a');
      commit(fixture.b, 'b');
      const first = ship(fixture, { name: 'a', cwd: fixture.a, args: ['main'], env: { HOLD: 'push-gate' } });
      await expect.poll(() => logged(fixture), SOON).toContain('a push-gate unchecked');
      const second = ship(fixture, { name: 'b', cwd: fixture.b, args: ['main'] });
      await expect.poll(second.output, SOON).toContain('waiting');
      writeFileSync(fixture.release, '');
      expect(await first.finished).toMatchObject({ code: 0 });
      const { code, output } = await second.finished;
      expect(code).toBe(1);
      expect(output).toContain('git merge origin/main');
      expect(logged(fixture).filter((line) => line.startsWith('b '))).toEqual([]);
      expect(remoteSha(fixture, 'main')).toBe(sha(fixture.a));
    },
    SLOW,
  );

  describe.each(['scripts/push-gate.ts', 'scripts/pre-push-mutate.ts'])('%s', (script) => {
    const target = (): void => {
      mkdirSync(join(fixture.a, 'src'));
      writeFileSync(join(fixture.a, 'src/x.ts'), 'export const x = 1;\n');
      git(fixture.a, 'add', '-A');
      commit(fixture.a, 'a');
    };

    it('runs nothing for the commit and base ship already checked', async () => {
      target();
      const receipt = passReceipt(sha(fixture.a), forkPoint(fixture.a));
      const { code, output } = await start(fixture, script, { name: 'a', cwd: fixture.a, env: { GATE_PASSED: receipt } }).finished;
      expect(code).toBe(0);
      expect(output).toContain('already checked');
      expect(logged(fixture)).toEqual([]);
    });

    it('checks again when the receipt is for another commit', async () => {
      target();
      const receipt = passReceipt(sha(fixture.a, 'HEAD~1'), forkPoint(fixture.a));
      await start(fixture, script, { name: 'a', cwd: fixture.a, env: { GATE_PASSED: receipt } }).finished;
      expect(logged(fixture)).not.toEqual([]);
    });
  });
});
