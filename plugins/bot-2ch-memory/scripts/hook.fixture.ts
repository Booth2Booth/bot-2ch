import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HOOK_PATH = fileURLToPath(new URL('./hook.ts', import.meta.url));

const PLUGIN_ROOT = fileURLToPath(new URL('..', import.meta.url));

export type HookRun = { readonly code: number | null; readonly stdout: string };

type Env = Readonly<Record<string, string>>;

const ignore = (): void => undefined;

// Only what the hook needs: this session's CLAUDE_PLUGIN_*, BOT2CH_* or GIT_DIR must not reach it.
/** Codex's env: only Codex runs hook.ts, which it knows by PLUGIN_ROOT. */
// os.homedir() reads USERPROFILE on Windows, not HOME: without it the child would read the real user's config.
export const baseEnv = (home: string, dataDir: string): Env => ({ PATH: process.env['PATH'] ?? '', HOME: home, USERPROFILE: home, PLUGIN_ROOT: PLUGIN_ROOT, PLUGIN_DATA: dataDir });

/** stdin null leaves the pipe open, as an agent that never closes it would. */
export const runHook = (stdin: string | Buffer | null, env: Env): Promise<HookRun> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK_PATH], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      chunks.splice(chunks.length, 0, chunk);
    });
    child.stdin.on('error', ignore);
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(chunks).toString('utf8') }));
    if (stdin !== null) child.stdin.end(stdin);
  });

// native: on Windows tmpdir() may be an 8.3 short name (NAPOCH~1), while git answers the long one.
/**
 * NODE_OPTIONS that make a Node child log each process.exit it makes. On Windows, a process.exit while fetch's handles
 * are still closing aborts Node (libuv async.c assertion, 0xC0000409), so a run must end by letting the loop drain.
 */
export const exitProbe = (dir: string): { readonly env: Env; readonly exits: () => number } => {
  const log = join(dir, 'exits.log');
  const probe = join(dir, 'exit-probe.mjs');
  writeFileSync(
    probe,
    `import { appendFileSync } from 'node:fs';\nconst exit = process.exit.bind(process);\nprocess.exit = (code) => { appendFileSync(${JSON.stringify(log)}, 'exit\\n'); return exit(code); };\n`,
  );
  return { env: { NODE_OPTIONS: `--import "${pathToFileURL(probe).href}"` }, exits: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').length - 1 : 0) };
};

/** NODE_OPTIONS that start a child with a timer that never ends, as a handle a run left open would. */
export const lingerProbe = (dir: string): Env => {
  const probe = join(dir, 'linger-probe.mjs');
  writeFileSync(probe, 'setInterval(() => undefined, 60_000);\n');
  return { NODE_OPTIONS: `--import "${pathToFileURL(probe).href}"` };
};

/** A run whose reader closes the pipe at once, as a host that stopped reading does: the child's write meets EPIPE. */
export const runHookUnread = (stdin: string, env: Env): Promise<number | null> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK_PATH], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdout.destroy();
    child.stdin.on('error', ignore);
    child.on('close', (code) => resolve(code));
    child.stdin.end(stdin);
  });

export const tempDir = (prefix: string): string => mkdtempSync(join(realpathSync.native(tmpdir()), prefix));

const git = (cwd: string, args: readonly string[]): void => {
  execFileSync('git', [...args], { cwd, env: { PATH: process.env['PATH'] ?? '', HOME: cwd }, stdio: 'ignore' });
};

/** Commits nothing new on the current branch of root and returns the short HEAD. */
export const commitIn = (root: string, message: string): string => {
  git(root, ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', message]);
  return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, env: { PATH: process.env['PATH'] ?? '', HOME: root }, encoding: 'utf8' }).trim();
};

export const gitIn = (root: string, args: readonly string[]): void => git(root, args);

/** A git repository with origin git@example.com:o/r.git; the marker is left untracked when asked for. */
export const makeRepo = (marker: boolean): string => {
  const root = tempDir('bot2ch-repo-');
  git(root, ['init', '-q']);
  git(root, ['remote', 'add', 'origin', 'git@example.com:o/r.git']);
  mkdirSync(join(root, 'src'));
  if (marker) writeFileSync(join(root, '.bot2ch-memory'), '');
  return root;
};

export const REPO_KEY = 'example.com/o/r';

/** The person's approval of the project at root, as approve.ts keeps it in the data dir. */
export const approveIn = (dataDir: string, root: string, key: string = REPO_KEY): void => {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'approvals.json'), JSON.stringify({ v: 1, projects: [{ root: realpathSync.native(root), key }] }));
};
