import { afterEach, describe, expect, it, vi } from 'vitest';

import { readLastFlush } from './last-flush.ts';
import { createFakeBoard, createMemoryFiles, type FakeBoard, type MemoryFiles } from './mod-host.fixture.ts';
import { createModMemory, type ModMemoryHost } from './mod-memory.ts';
import { MOD_FLUSH_BUDGET_MS } from './mod-flush.ts';
import { RECALL_BLOCK_NAME } from './recall-context.ts';

const ROOT = '/work/repo';
const DATA = '/data';
const HOME = '/home/u';
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const OPTIONS = { url: 'https://bbs.example.com' };
const CORE = [{ name: 'currentDate', text: 'today' }];

type Setup = {
  readonly marker?: boolean;
  readonly options?: Readonly<Record<string, unknown>>;
  /** What $.model.complete does before it answers; the summary it answers is always 要約. */
  readonly onSummary?: (timeoutMs: number) => void;
  readonly failWrites?: boolean;
};

const setUp = (setup: Setup = {}) => {
  const files: MemoryFiles = createMemoryFiles(setup.marker === false ? { [`${ROOT}/README.md`]: '' } : { [`${ROOT}/.bot2ch-memory`]: '' });
  const board: FakeBoard = createFakeBoard();
  const timers: (() => void)[] = [];
  const waited: Promise<unknown>[] = [];
  const runs: string[] = [];
  const summaries: number[] = [];
  const host: ModMemoryHost = {
    fs: {
      read: async (path) => files.read(path),
      write: async (path, text) => {
        if (setup.failWrites === true) throw new Error('HooksError: write failed: EACCES');
        files.write(path, text);
      },
      rename: async (from, to) => files.rename(from, to),
      remove: async (path) => files.remove(path),
      list: async (path) => files.list(path),
      stat: async (path) => files.stat(path),
    },
    http: { fetch: async (_url, init) => board.respond(init.body ?? '') },
    process: {
      run: async (argv) => {
        runs.push(argv.join(' '));
        if (argv[0] === 'chmod') return { exitCode: 0, stdout: '', stderr: '' };
        // ls-files --error-unmatch: exit 1 is an untracked marker; any other git read is not answered.
        return { exitCode: argv.includes('ls-files') ? 1 : 128, stdout: '', stderr: '' };
      },
      hookEnv: async () => ({ CLAUDE_PLUGIN_DATA: DATA, CLAUDE_PLUGIN_ROOT: '/plugin' }),
    },
    env: { get: async (name) => (name === 'HOME' ? HOME : undefined) },
    session: {
      root: async () => ROOT,
      id: async () => 'sess-1',
      waitUntil: (work) => {
        waited.push(work);
      },
    },
    vcs: { detect: async () => ({ vcs: 'git', root: ROOT, mainRoot: null, revision: SHA, branch: 'trunk', remote: 'git@github.com:owner/repo.git' }) },
    clock: {
      after: (_ms, fn) => {
        timers.push(fn);
      },
    },
    model: {
      complete: async (request) => {
        summaries.push(request.timeoutMs);
        setup.onSummary?.(request.timeoutMs);
        return { isAnswered: true, text: '要約' };
      },
    },
  };
  const memory = createModMemory(host, setup.options ?? OPTIONS);
  // Runs what the hooks left on the clock, then waits for everything they handed $.session.waitUntil.
  const settle = async (): Promise<void> => {
    timers.splice(0).forEach((fn) => fn());
    await Promise.all(waited.splice(0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const spool = (): readonly string[] => files.paths().filter((path) => path.startsWith(`${DATA}/spool/`));
  const lastFlush = () => readLastFlush(files.text(`${DATA}/last-flush.json`) ?? '');
  return { memory, files, board, runs, summaries, waited, settle, spool, lastFlush };
};

const editCall = { tool: 'Edit', file_path: `${ROOT}/src/wired.ts`, old_string: 'a', new_string: 'b' };
const turn = { answer: 'wired it', usage: { model: 'claude-test-1' } };

afterEach(() => {
  vi.useRealTimers();
});

describe('createModMemory, one turn', () => {
  it('spools the prompt, the edit and the answer, and posts them once after the turn', async () => {
    const { memory, board, settle, spool, lastFlush } = setUp();
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.toolCall(editCall);
    await memory.turnComplete(turn);
    expect(board.calls).toEqual([]);
    await settle();
    const posts = board.calls.filter((call) => call.name === 'post');
    expect(posts).toHaveLength(1);
    const body = String(posts[0]?.args['body']);
    expect([body.includes('wire the mod'), body.includes('src/wired.ts'), body.includes('wired it'), body.split('\n').at(-1)]).toEqual([
      true,
      true,
      true,
      `<sub>session sess-1 · claude-code · claude-test-1 · trunk@${SHA}</sub>`,
    ]);
    expect(spool()).toEqual([]);
    expect(lastFlush()).toMatchObject({ writer: 'mod', outcome: 'posted', key: 'github.com/owner/repo', posted: 1 });
  });

  it('hands the flush to $.session.waitUntil and starts it only after the hook', async () => {
    const { memory, board, waited } = setUp();
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.turnComplete(turn);
    expect([waited.length, board.calls.length]).toEqual([1, 0]);
  });

  it('flushes nothing for a subagent turn: its calls are in the main turn', async () => {
    const { memory, waited, spool } = setUp();
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.turnComplete({ ...turn, agentId: 'agent-1' });
    expect([waited.length, spool().length]).toEqual([0, 1]);
  });

  it('records nothing, and starts no flush, in a project that has not opted in', async () => {
    const { memory, files, board, waited } = setUp({ marker: false });
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.toolCall(editCall);
    await memory.turnComplete(turn);
    expect([files.paths().filter((path) => path.startsWith(DATA)), waited.length, board.calls]).toEqual([[], 0, []]);
  });

  it('keeps the spool when the marker is gone by the flush: the gate is decided again before posting', async () => {
    const { memory, files, board, settle, spool, lastFlush } = setUp();
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.turnComplete(turn);
    files.remove(`${ROOT}/.bot2ch-memory`);
    await settle();
    expect([board.calls, spool().length, lastFlush()?.outcome]).toEqual([[], 1, 'not-recorded']);
  });

  it('fails open: a host that refuses every write still lets each hook go on', async () => {
    const { memory } = setUp({ failWrites: true });
    await expect(memory.promptSubmit({ text: 'wire the mod' })).resolves.toBeUndefined();
    await expect(memory.toolCall(editCall)).resolves.toBeUndefined();
    await expect(memory.turnComplete(turn)).resolves.toBeUndefined();
  });
});

describe('createModMemory, the flush deadline', () => {
  const summarizing = (onSummary: (timeoutMs: number) => void) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000_000);
    return setUp({ options: { ...OPTIONS, summarizer: 'claude' }, onSummary });
  };

  it('gives the summary 20 s and still posts in the reserve it leaves, all inside the budget', async () => {
    const { memory, board, settle, summaries } = summarizing((timeoutMs) => vi.setSystemTime(Date.now() + timeoutMs));
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.turnComplete(turn);
    await settle();
    expect([summaries, board.calls.filter((call) => call.name === 'post').length]).toEqual([[20_000], 1]);
    expect(Date.now() - 1_000_000).toBeLessThanOrEqual(MOD_FLUSH_BUDGET_MS);
  });

  it('calls nothing past the deadline: a summary that overran leaves the batch for the next turn', async () => {
    const { memory, board, settle, spool, lastFlush } = summarizing(() => vi.setSystemTime(Date.now() + MOD_FLUSH_BUDGET_MS));
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.turnComplete(turn);
    await settle();
    expect([board.calls, spool().filter((path) => path.includes('pending-')).length, lastFlush()?.outcome, lastFlush()?.reason]).toEqual([
      [],
      1,
      'failed',
      'network; the batch waits for the next Stop',
    ]);
  });
});

describe('createModMemory, the recall', () => {
  it('adds the recall block after the core blocks, and saves the mentions cursor only after answering', async () => {
    const { memory, files, settle } = setUp();
    // A post gives the identity its trip, which the mentions cursor is kept under.
    await memory.promptSubmit({ text: 'wire the mod' });
    await memory.turnComplete(turn);
    await settle();
    const blocks = await memory.promptContext(CORE);
    expect(blocks.map((block) => block.name)).toEqual(['currentDate', RECALL_BLOCK_NAME]);
    const cursorFiles = (): readonly string[] => files.paths().filter((path) => path.endsWith('/mentions.json'));
    const before = cursorFiles();
    await settle();
    expect([before, cursorFiles().length]).toEqual([[], 1]);
  });

  it('tells a project that has not opted in how to opt in', async () => {
    const { memory } = setUp({ marker: false });
    const blocks = await memory.promptContext(CORE);
    expect(blocks.at(-1)?.text).toContain('github.com/owner/repo は記録していません');
  });

  it('answers the core blocks untouched when the recall throws', async () => {
    const { memory } = setUp({ failWrites: true });
    expect(await memory.promptContext(CORE)).toEqual(expect.arrayContaining(CORE));
  });
});
