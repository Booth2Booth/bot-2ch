import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createNodePlatform, createNodeProcess, nodeFS, nodeRealPath } from './platform-node.ts';
import { err, ok } from './result.ts';

// A spy that still runs the real execFile, so the runner keeps starting real processes.
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn<typeof actual.execFile>(actual.execFile) };
});

const isPOSIX = process.platform !== 'win32';
const modeOf = (path: string): number => statSync(path).mode & 0o777;
const codeOf = async (promise: Promise<unknown>): Promise<unknown> =>
  Reflect.get(
    Object(
      await promise.then(
        () => null,
        (e: unknown) => e,
      ),
    ),
    'code',
  );

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bot2ch-platform-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('nodeFS', () => {
  it('reads back the bytes it wrote', async () => {
    await nodeFS.write(join(dir, 'a.txt'), 'こんにちは');
    expect(new TextDecoder().decode(await nodeFS.read(join(dir, 'a.txt')))).toBe('こんにちは');
    await nodeFS.write(join(dir, 'b.bin'), new Uint8Array([1, 2, 255]));
    expect([...(await nodeFS.read(join(dir, 'b.bin')))]).toEqual([1, 2, 255]);
  });

  it('rejects a missing file with ENOENT', async () => {
    expect(await codeOf(nodeFS.read(join(dir, 'missing')))).toBe('ENOENT');
  });

  it.runIf(isPOSIX)('writes and appends with the mode it is given', async () => {
    await nodeFS.write(join(dir, 'w'), 'x', { mode: 0o600 });
    await nodeFS.append(join(dir, 'a'), 'x', { mode: 0o600 });
    expect([modeOf(join(dir, 'w')), modeOf(join(dir, 'a'))]).toEqual([0o600, 0o600]);
  });

  it('creates a whole file only when nothing is there, and leaves no other file behind', async () => {
    const path = join(dir, 'whole.json');
    expect(await codeOf(nodeFS.createWith(path, 'first', { mode: 0o600 }))).toBe(undefined);
    expect(await codeOf(nodeFS.createWith(path, 'second', { mode: 0o600 }))).toBe('EEXIST');
    expect([readFileSync(path, 'utf8'), readdirSync(dir)]).toEqual(['first', ['whole.json']]);
  });

  it.runIf(isPOSIX)('creates a whole file with the mode it is given', async () => {
    await nodeFS.createWith(join(dir, 'whole.json'), 'x', { mode: 0o600 });
    expect(modeOf(join(dir, 'whole.json'))).toBe(0o600);
  });

  it('lets one of creates at once win', async () => {
    const path = join(dir, 'whole.json');
    const codes = await Promise.all(['a', 'b', 'c'].map(async (text) => codeOf(nodeFS.createWith(path, text))));
    expect([codes.filter((code) => code === undefined).length, codes.filter((code) => code === 'EEXIST').length, readdirSync(dir)]).toEqual([1, 2, ['whole.json']]);
  });

  // Many at once keep the file threads busy, so a removal nobody waited for is still pending when its create answers.
  it('has removed its temporary file by the time a create answers', async () => {
    const left = await Promise.all(
      Array.from({ length: 64 }, async (_, index) => {
        const own = join(dir, String(index));
        await nodeFS.mkdir(own);
        await nodeFS.createWith(join(own, 'whole.json'), 'x');
        return readdirSync(own);
      }),
    );
    expect(left).toEqual(Array.from({ length: 64 }, () => ['whole.json']));
  });

  it('rejects ENOENT for a create in a missing folder', async () => {
    expect(await codeOf(nodeFS.createWith(join(dir, 'no', 'a'), 'x'))).toBe('ENOENT');
  });

  it.runIf(isPOSIX)('answers the real path behind a symlink, and rejects ENOENT for a missing one', async () => {
    symlinkSync(dir, join(dir, 'link'));
    expect(await nodeFS.realPath(join(dir, 'link'))).toBe(realpathSync.native(dir));
    expect(await codeOf(nodeFS.realPath(join(dir, 'missing')))).toBe('ENOENT');
  });

  it('creates a file only when nothing is there: one of concurrent creates wins, the others reject EEXIST', async () => {
    const lock = join(dir, 'x.lock');
    const create = nodeFS.createExclusive ?? (async () => Promise.reject(new Error('no createExclusive')));
    expect([await codeOf(create(lock)), await codeOf(create(lock))]).toEqual([undefined, 'EEXIST']);
    expect(readFileSync(lock, 'utf8')).toBe('');
    const racing = [0, 1, 2, 3].map(async () => codeOf(create(join(dir, 'race.lock'))));
    const codes = [await racing[0], await racing[1], await racing[2], await racing[3]];
    expect(codes.filter((code) => code === undefined)).toHaveLength(1);
    expect(codes.filter((code) => code === 'EEXIST')).toHaveLength(3);
  });

  it('rejects an exclusive create below a missing directory with ENOENT', async () => {
    expect(await codeOf(nodeFS.createExclusive?.(join(dir, 'missing', 'x.lock')) ?? Promise.reject(new Error('no createExclusive')))).toBe('ENOENT');
  });

  it.runIf(isPOSIX)('creates an exclusive file with the mode it is given', async () => {
    await nodeFS.createExclusive?.(join(dir, 'x.lock'), { mode: 0o600 });
    expect(modeOf(join(dir, 'x.lock'))).toBe(0o600);
  });

  it('appends after what is there', async () => {
    await nodeFS.append(join(dir, 'log'), 'one\n');
    await nodeFS.append(join(dir, 'log'), new TextEncoder().encode('two\n'));
    expect(readFileSync(join(dir, 'log'), 'utf8')).toBe('one\ntwo\n');
  });

  it('renames over the target, and rejects a missing source with ENOENT', async () => {
    writeFileSync(join(dir, 'from'), 'new');
    writeFileSync(join(dir, 'to'), 'old');
    await nodeFS.rename(join(dir, 'from'), join(dir, 'to'));
    expect(readFileSync(join(dir, 'to'), 'utf8')).toBe('new');
    expect(await codeOf(nodeFS.rename(join(dir, 'from'), join(dir, 'to')))).toBe('ENOENT');
  });

  it('removes a file, and rejects a missing one with ENOENT', async () => {
    writeFileSync(join(dir, 'f'), 'x');
    await nodeFS.remove(join(dir, 'f'));
    expect(await nodeFS.list(dir)).toEqual([]);
    expect(await codeOf(nodeFS.remove(join(dir, 'f')))).toBe('ENOENT');
  });

  it('removes a tree, and a missing one quietly', async () => {
    await nodeFS.mkdir(join(dir, 't', 'nested'));
    writeFileSync(join(dir, 't', 'nested', 'f'), 'x');
    await nodeFS.removeTree(join(dir, 't'));
    await nodeFS.removeTree(join(dir, 't'));
    expect(await nodeFS.list(dir)).toEqual([]);
  });

  it('lists the names in a directory', async () => {
    writeFileSync(join(dir, 'b'), '');
    writeFileSync(join(dir, 'a'), '');
    expect([...(await nodeFS.list(dir))].sort()).toEqual(['a', 'b']);
  });

  it('stats the size and the mtime, and sets the mtime', async () => {
    writeFileSync(join(dir, 'f'), 'abcd');
    await nodeFS.setMtime(join(dir, 'f'), 1_234_567_000);
    expect(await nodeFS.stat(join(dir, 'f'))).toEqual({ size: 4, mtimeMs: 1_234_567_000 });
  });

  it('truncates to the length it is given', async () => {
    writeFileSync(join(dir, 'f'), 'abcdef');
    await nodeFS.truncate(join(dir, 'f'), 2);
    expect(readFileSync(join(dir, 'f'), 'utf8')).toBe('ab');
  });

  it.runIf(isPOSIX)('creates directories and parents with the mode, and leaves an existing one alone', async () => {
    await nodeFS.mkdir(join(dir, 'p', 'q'), { mode: 0o700 });
    expect(modeOf(join(dir, 'p', 'q'))).toBe(0o700);
    await nodeFS.chmod(join(dir, 'p', 'q'), 0o755);
    await nodeFS.mkdir(join(dir, 'p', 'q'), { mode: 0o700 });
    expect(modeOf(join(dir, 'p', 'q'))).toBe(0o755);
  });

  it('makes a fresh temp dir under the system temp dir with the prefix', async () => {
    const made = await nodeFS.makeTempDir('bot2ch-made-');
    try {
      expect(made.startsWith(join(tmpdir(), 'bot2ch-made-'))).toBe(true);
      expect(await nodeFS.list(made)).toEqual([]);
    } finally {
      rmSync(made, { recursive: true, force: true });
    }
  });
});

describe('nodeRealPath', () => {
  it('follows a symlink, keeps a new file under its real parent, and keeps a path with no real parent as written', () => {
    const real = realpathSync.native(dir);
    writeFileSync(join(real, 'a.ts'), '');
    symlinkSync(join(real, 'a.ts'), join(real, 'link.ts'));
    expect(nodeRealPath(join(real, 'link.ts'))).toBe(join(real, 'a.ts'));
    expect(nodeRealPath(join(dir, 'new.ts'))).toBe(join(real, 'new.ts'));
    expect(nodeRealPath(join(dir, 'missing', 'new.ts'))).toBe(join(dir, 'missing', 'new.ts'));
  });

  // Where tmpdir() is an 8.3 short name (C:\Users\NAPOCH~1), an edit path written through it names a file under the long root git reports.
  it.runIf(process.platform === 'win32')('spells a path the long way git does, not as an 8.3 short name', () => {
    expect(nodeRealPath(join(tmpdir(), 'new.ts'))).toBe(join(realpathSync.native(tmpdir()), 'new.ts'));
  });
});

describe('createNodeProcess', () => {
  const node = process.execPath;

  it('returns the exit code and stdout of any exit', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.stdout.write("out"); process.exit(3)'], { cwd: dir, timeoutMS: 5000 })).toEqual(ok({ exitCode: 3, stdout: 'out' }));
    expect(await run([node, '-e', ''], { cwd: dir, timeoutMS: 5000 })).toEqual(ok({ exitCode: 0, stdout: '' }));
  });

  it('feeds stdin', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.stdin.pipe(process.stdout)'], { cwd: dir, timeoutMS: 5000, stdin: 'こんにちは' })).toEqual(ok({ exitCode: 0, stdout: 'こんにちは' }));
  });

  it('survives a child that closes stdin before the input is written', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.stdin.destroy(); process.stdout.write("ok")'], { cwd: dir, timeoutMS: 5000, stdin: 'x'.repeat(1_000_000) })).toEqual(ok({ exitCode: 0, stdout: 'ok' }));
  });

  it('runs in the given directory', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.stdout.write(process.cwd())'], { cwd: dir, timeoutMS: 5000 })).toEqual(ok({ exitCode: 0, stdout: realpathSync(dir) }));
  });

  // Windows adds variables of its own to every child's environment.
  it.runIf(isPOSIX)('gives the child exactly the env it is passed', async () => {
    const { run } = createNodeProcess();
    const script = 'process.stdout.write(`${process.env.BOT2CH_MEMORY_DISABLED}:${process.env.PATH === undefined ? "no" : "yes"}`)';
    expect(await run([node, '-e', script], { cwd: dir, timeoutMS: 5000, env: { BOT2CH_MEMORY_DISABLED: '1' } })).toEqual(ok({ exitCode: 0, stdout: '1:no' }));
  });

  it('inherits this process env without the names it is told to drop', async () => {
    vi.stubEnv('BOT2CH_PLATFORM_KEEP', 'kept');
    vi.stubEnv('BOT2CH_PLATFORM_DROP', 'dropped');
    try {
      const { run } = createNodeProcess();
      const script = 'process.stdout.write(`${process.env.BOT2CH_PLATFORM_KEEP}:${process.env.BOT2CH_PLATFORM_DROP}`)';
      expect(await run([node, '-e', script], { cwd: dir, timeoutMS: 5000, withoutEnv: new Set(['BOT2CH_PLATFORM_DROP']) })).toEqual(ok({ exitCode: 0, stdout: 'kept:undefined' }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('adds names to the env this process gives the child, over a value of its own', async () => {
    vi.stubEnv('BOT2CH_PLATFORM_KEEP', 'kept');
    vi.stubEnv('BOT2CH_PLATFORM_ADD', 'inherited');
    try {
      const { run } = createNodeProcess();
      const script = 'process.stdout.write(`${process.env.BOT2CH_PLATFORM_KEEP}:${process.env.BOT2CH_PLATFORM_ADD}`)';
      expect(await run([node, '-e', script], { cwd: dir, timeoutMS: 5000, addEnv: { BOT2CH_PLATFORM_ADD: 'added' } })).toEqual(ok({ exitCode: 0, stdout: 'kept:added' }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('times out a command that runs too long', async () => {
    const { run } = createNodeProcess();
    const started = Date.now();
    expect(await run([node, '-e', 'setTimeout(() => {}, 10000)'], { cwd: dir, timeoutMS: 200 })).toEqual(err({ kind: 'timeout' }));
    expect(Date.now() - started).toBeLessThan(5000);
  });

  // Windows has no signals: process.kill there ends the child with an exit code.
  it.runIf(isPOSIX)('fails a command that dies of a signal', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.kill(process.pid, "SIGKILL")'], { cwd: dir, timeoutMS: 5000 })).toMatchObject({ ok: false, error: { kind: 'failed' } });
  });

  it('fails a command that writes past the 1 MiB output cap', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.stdout.write("x".repeat(2 * 1024 * 1024))'], { cwd: dir, timeoutMS: 5000 })).toMatchObject({
      ok: false,
      error: { kind: 'failed', message: expect.stringContaining('maxBuffer') },
    });
  });

  it('gives an empty stdin when it is given none', async () => {
    const { run } = createNodeProcess();
    expect(await run([node, '-e', 'process.stdin.pipe(process.stdout)'], { cwd: dir, timeoutMS: 5000 })).toEqual(ok({ exitCode: 0, stdout: '' }));
  });

  it('fails when the command does not exist', async () => {
    const { run } = createNodeProcess();
    expect(await run(['bot2ch-no-such-command'], { cwd: dir, timeoutMS: 5000, stdin: 'x' })).toMatchObject({ ok: false, error: { kind: 'failed' } });
  });

  // A detached flush child runs these: on Windows a console child of it would open a window of its own.
  it('starts the command with its console window hidden', async () => {
    vi.mocked(execFile).mockClear();
    await createNodeProcess().run([node, '-e', ''], { cwd: dir, timeoutMS: 5000 });
    expect(vi.mocked(execFile)).toHaveBeenCalledWith(node, ['-e', ''], expect.objectContaining({ windowsHide: true }), expect.any(Function));
  });

  it('kills the commands still running', async () => {
    const runner = createNodeProcess();
    const started = Date.now();
    const pending = runner.run([node, '-e', 'setTimeout(() => {}, 10000)'], { cwd: dir, timeoutMS: 20_000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    runner.killAll();
    runner.killAll();
    expect((await pending).ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('forgets only the command that finished', async () => {
    const runner = createNodeProcess();
    const slow = runner.run([node, '-e', 'setTimeout(() => {}, 10000)'], { cwd: dir, timeoutMS: 20_000 });
    await runner.run([node, '-e', ''], { cwd: dir, timeoutMS: 5000 });
    expect(runner.running()).toBe(1);
    runner.killAll();
    expect((await slow).ok).toBe(false);
    expect(runner.running()).toBe(0);
  });
});

describe('createNodePlatform', () => {
  it('wires node:fs, the runner, the global fetch, the clock, the env and the home dir', () => {
    vi.stubEnv('BOT2CH_PLATFORM_ENV', 'set');
    try {
      const runner = createNodeProcess();
      const platform = createNodePlatform(runner, '/home/u');
      expect(platform.fs).toBe(nodeFS);
      expect(platform.process.run).toBe(runner.run);
      expect(platform.http.fetch).toBe(fetch);
      expect(platform.clock.now).toBe(Date.now);
      expect(platform.env.get('BOT2CH_PLATFORM_ENV')).toBe('set');
      expect(platform.env.get('BOT2CH_PLATFORM_UNSET')).toBeUndefined();
      expect(platform.home).toBe('/home/u');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
