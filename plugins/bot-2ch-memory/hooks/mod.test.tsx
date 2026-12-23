// Run by `claude plugin test` (scripts/plugin-test.ts stages the plugin without its vitest files); vitest and tsgo skip .tsx here.
import { expect, mock, test } from 'claude-code/testing';

import { createFakeBoard, createMemoryFiles } from '../scripts/mod-host.fixture.ts';

const ROOT = '/work/repo';
const DATA = '/data';
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

// chmod 700 fails on a directory that is not there, as on disk; ls-files exit 1 is an untracked marker, the person's own.
const exitOf = (argv: readonly string[], isDir: (path: string) => boolean): number => {
  if (argv[0] === 'chmod') return isDir(argv[2] ?? '') ? 0 : 1;
  return argv.includes('ls-files') ? 1 : 128;
};

const answer = <T,>(read: () => T): { value: T } | { deny: string } => {
  try {
    return { value: read() };
  } catch (e) {
    return { deny: e instanceof Error ? e.message : String(e) };
  }
};

// A fresh data dir, as the host hands it out: there and empty, with no spool/ yet.
test('a prompt, an Edit and the turn end spool one batch and post it once', { options: { url: 'https://bbs.example.com' } }, async ($, on) => {
  const files = createMemoryFiles({ [`${ROOT}/.bot2ch-memory`]: '', [`${DATA}/approvals.json`]: JSON.stringify({ v: 1, projects: [{ root: ROOT, key: 'github.com/owner/repo' }] }) }, [DATA]);
  const board = createFakeBoard();
  const clock = mock.clock(on, { now: 1_000_000 });
  mock.env(on, { HOME: '/home/u' });

  // Nothing sits beneath the mod: each hook here answers a $ call as the engine would.
  on('fs.read', (_, e) => answer(() => files.read(e.path)));
  // A write at a version answers { isSet, version }: the spool claim takes `<spool>.lock` that way.
  on('fs.write', (_, e) => {
    const written = files.write(e.path, e.text, e.ifVersion);
    return { value: e.ifVersion === undefined ? undefined : written };
  });
  on('fs.rename', (_, e) => answer(() => files.rename(e.from, e.to)));
  on('fs.remove', (_, e) => answer(() => files.remove(e.path)));
  on('fs.list', (_, e) => answer(() => files.list(e.path).map((entry) => ({ ...entry, size: 0, mtimeMs: 1, isLink: false }))));
  on('fs.stat', (_, e) => answer(() => ({ ...files.stat(e.path), kind: 'file' as const, isLink: false })));
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: DATA, CLAUDE_PLUGIN_ROOT: '/plugin' } }));
  on('process.run', (_, e) => ({ value: { exitCode: exitOf(e.argv, files.isDir), stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }));
  on('session.root', () => ({ value: ROOT }));
  on('session.id', () => ({ value: 'sess-kit' }));
  on('session.waitUntil', () => ({ value: undefined }));
  on('vcs.detect', () => ({ vcs: 'git', root: ROOT, mainRoot: null, revision: SHA, branch: 'trunk', defaultBranch: 'trunk', remote: 'https://github.com/owner/repo.git' }));
  on('http.fetch', (_, e) => ({ value: board.respond(typeof e.init?.body === 'string' ? e.init.body : '') }));

  on('session.start', (_, e) => ({ cwd: e.cwd }));
  on('prompt.submit', (_, e) => ({ text: e.text }));
  on('tool.call', () => ({ result: {} }));
  on('turn.complete', (_, e) => ({ text: e.answer }));

  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true });
  await $.prompt.submit({ text: 'wire the mod', wait: false, origin: { kind: 'composer' } });
  await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/src/wired.ts`, old_string: 'a', new_string: 'b' });
  await $.turn.complete({ answer: 'wired it', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' });
  expect([board.calls, files.paths().filter((path) => path.startsWith(`${DATA}/spool/`)).length]).toEqual([[], 1]);

  // The flush starts on $.clock.after(0) once the hook is done; each step of it settles as the clock moves.
  for (let step = 0; step < 50 && files.paths().some((path) => path.startsWith(`${DATA}/spool/`)); step += 1) await clock.advance(1);

  const posts = board.calls.filter((call) => call.name === 'post');
  expect(posts.length).toBe(1);
  const body = String(posts[0]?.args['body']);
  expect([body.includes('wire the mod'), body.includes('src/wired.ts'), body.includes('wired it')]).toEqual([true, true, true]);
  expect(files.paths().filter((path) => path.startsWith(`${DATA}/spool/`))).toEqual([]);
});
