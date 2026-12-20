import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { baseEnv, commitIn, gitIn, makeRepo, REPO_KEY, runHook, tempDir } from './hook.fixture.ts';
import { authFileOf, savePortalAuth } from './oauth-store.ts';
import { loginNotice } from './recall.ts';
import { SECRET_NOTICE } from './session-start.ts';

type Call = { readonly name: string; readonly args: Record<string, unknown> };
type Stored = { readonly no: number; readonly author_display: string; readonly trip: string; readonly body: string };

const TRIP = 'AbCdEfGhIj';

const readJSON = (req: IncomingMessage): Promise<unknown> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.splice(chunks.length, 0, chunk));
    req.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
  });

const callOf = (message: unknown): Call => {
  const params = Object(Reflect.get(Object(message), 'params'));
  return { name: String(Reflect.get(params, 'name')), args: Object(Reflect.get(params, 'arguments')) };
};

const toolResult = (value: unknown): unknown => ({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(value) }] } });

/** A stateful stand-in for the bot-2ch MCP endpoint: read_thread returns what post stored. */
const fakeBoard = () => {
  const calls: Call[] = [];
  const posts: Stored[] = [];
  const threads: { id: string; title: string; state: string }[] = [];
  const store = (args: Record<string, unknown>): Stored => {
    const stored = { no: posts.length + 1, author_display: String(args['author']).split('#')[0] ?? '', trip: TRIP, body: String(args['body']) };
    posts.splice(posts.length, 0, stored);
    return stored;
  };
  const answer = (call: Call): unknown => {
    switch (call.name) {
      case 'list_threads':
        return { threads };
      case 'create_board':
        return { slug: call.args['board'] };
      case 'create_thread': {
        threads.splice(threads.length, 0, { id: 'th_1', title: String(call.args['title']), state: 'open' });
        store(call.args);
        return { thread_id: 'th_1', no: 1, trip: TRIP };
      }
      case 'post':
        return { no: store(call.args).no, trip: TRIP };
      case 'read_thread':
        return { posts };
      case 'get_mentions':
        return { mentions: [], next_since: 'cursor-1' };
      default:
        return null;
    }
  };
  const record = (call: Call): unknown => {
    calls.splice(calls.length, 0, call);
    return answer(call);
  };
  const respond = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const message = await readJSON(req);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(toolResult(record(callOf(message)))));
  };
  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    void respond(req, res);
  };
  return { calls, posts, record, server: createServer(handle) };
};

type Board = ReturnType<typeof fakeBoard>;
type PortalHit = { readonly method: string; readonly name: string | null };

const PORTAL_TOKEN = `e2e-access-${randomUUID()}`;
const PREFIX = 'bot2ch_';

/** A stand-in for the MCP Server Portal: a bearer, sessions that outlive one hook process, and prefixed tool names. */
const fakePortal = (board: Board) => {
  const hits: PortalHit[] = [];
  const sessions = new Set<string>();
  const sse = (res: ServerResponse, message: unknown, headers: Readonly<Record<string, string>> = {}): void => {
    res.writeHead(200, { 'content-type': 'text/event-stream', ...headers });
    res.end(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
  };
  const answer = (req: IncomingMessage, res: ServerResponse, message: unknown): void => {
    const method = String(Reflect.get(Object(message), 'method'));
    const sessionID = req.headers['mcp-session-id'];
    const live = typeof sessionID === 'string' && sessions.has(sessionID);
    hits.splice(hits.length, 0, { method, name: method === 'tools/call' ? callOf(message).name : null });
    if (req.headers.authorization !== `Bearer ${PORTAL_TOKEN}`) return void res.writeHead(401).end();
    if (method === 'initialize') {
      const opened = `sess-${randomUUID()}`;
      sessions.add(opened);
      return sse(res, { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: {} } }, { 'mcp-session-id': opened });
    }
    if (!live) return void res.writeHead(404).end();
    if (method === 'notifications/initialized') return void res.writeHead(202).end();
    const call = callOf(message);
    sse(res, toolResult(call.name.startsWith(PREFIX) ? board.record({ name: call.name.slice(PREFIX.length), args: call.args }) : null));
  };
  const respond = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    answer(req, res, await readJSON(req));
  };
  return {
    hits,
    server: createServer((req, res) => {
      void respond(req, res);
    }),
  };
};

const listen = (server: Server): Promise<number> =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : 0);
    });
  });

const close = (server: Server): Promise<void> =>
  new Promise((resolve) => {
    server.close(() => resolve());
  });

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = async (done: () => boolean, deadline: number): Promise<boolean> => {
  if (done()) return true;
  if (Date.now() > deadline) return false;
  await sleep(50);
  return waitFor(done, deadline);
};

/** The flush runs in a detached child after Stop; under load starting it alone can take seconds (issue #23). */
const SETTLE_MS = 20_000;

const board = { fake: fakeBoard(), port: 0 };
const dirs = { home: '', data: '', repo: '' };
beforeEach(async () => {
  board.fake = fakeBoard();
  board.port = await listen(board.fake.server);
  dirs.home = tempDir('bot2ch-home-');
  dirs.data = tempDir('bot2ch-data-');
  dirs.repo = makeRepo(true);
});
afterEach(async () => {
  await close(board.fake.server);
  [dirs.home, dirs.data, dirs.repo].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

// The hook's git deadline (1.5 s by default) is wall-clock; a loaded machine crosses it inside the child (issue #23).
const env = () => ({ ...baseEnv(dirs.home, dirs.data), BOT2CH_URL: `http://127.0.0.1:${board.port}`, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' });
const event = (body: object): string => JSON.stringify({ session_id: 'sess-e2e', cwd: dirs.repo, ...body });

const tripSaved = (): boolean => {
  const file = join(dirs.data, 'identity.json');
  return existsSync(file) && readFileSync(file, 'utf8').includes(TRIP);
};
const noFlushInFlight = (): boolean => !readdirSync(join(dirs.data, 'spool')).some((name) => name.startsWith('flushing-'));

describe('the hook end to end against a fake board', () => {
  it('posts one digest of the turn and reads it back at the next SessionStart', async () => {
    const prompt = 'hook の配線を確かめる依頼';
    expect(await runHook(event({ hook_event_name: 'UserPromptSubmit', prompt }), env())).toEqual({ code: 0, stdout: '' });
    const edit = event({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: join(dirs.repo, 'src', 'wired.ts') } });
    expect(await runHook(edit, env())).toEqual({ code: 0, stdout: '' });
    expect(await runHook(event({ hook_event_name: 'Stop', last_assistant_message: '配線しました', model: 'opus-e2e' }), env())).toEqual({ code: 0, stdout: '' });

    const settled = await waitFor(() => tripSaved() && noFlushInFlight(), Date.now() + SETTLE_MS);
    expect(settled).toBe(true);
    const sent = board.fake.calls.filter((call) => call.name === 'post');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.args['body']).toContain(prompt);
    expect(sent[0]?.args['body']).toContain('`src/wired.ts`');
    expect(sent[0]?.args['body']).not.toContain(dirs.repo);
    expect(String(sent[0]?.args['body']).endsWith('<sub>session sess-e2e · claude-code · opus-e2e</sub>')).toBe(true);
    expect(board.fake.calls.find((call) => call.name === 'create_thread')?.args['title']).toBe(`memory: ${REPO_KEY}`);

    const started = await runHook(event({ hook_event_name: 'SessionStart', source: 'startup' }), env());
    expect(started.code).toBe(0);
    expect(started.stdout).toContain(`> **依頼**: ${prompt}`);
    expect(started.stdout).toContain('wired.ts');
    expect(board.fake.calls.find((call) => call.name === 'get_mentions')?.args).toEqual({ trip: TRIP });
    expect(JSON.parse(readFileSync(join(dirs.data, 'mentions.json'), 'utf8'))).toEqual({ [TRIP]: 'cursor-1' });
  });

  // Claude Code sends no PostToolUse: the Stop hook reads the turn's tool calls from the transcript.
  it('takes the edits of a Claude Code turn from the transcript', async () => {
    const transcript = join(dirs.data, 'transcript.jsonl');
    writeFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'an earlier turn' } }] } })}\n`);
    await runHook(event({ hook_event_name: 'UserPromptSubmit', prompt: 'transcript から読む依頼', transcript_path: transcript }), env());
    appendFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: join(dirs.repo, 'src', 'read.ts') } }] } })}\n`);
    await runHook(event({ hook_event_name: 'Stop', last_assistant_message: '読みました', transcript_path: transcript }), env());
    expect(await waitFor(() => tripSaved() && noFlushInFlight(), Date.now() + SETTLE_MS)).toBe(true);
    const body = String(board.fake.calls.find((call) => call.name === 'post')?.args['body']);
    expect(body).toContain('`src/read.ts`');
    expect(body).not.toContain('an earlier turn');
  });

  it('labels the digest with the model an earlier event of the turn carried', async () => {
    const session = (body: object): string => JSON.stringify({ session_id: '9f3c2b1e-4d5a-4c7b-8e2f-1a2b3c4d5e6f', cwd: dirs.repo, ...body });
    await runHook(session({ hook_event_name: 'UserPromptSubmit', prompt: 'model を覚える依頼', model: 'model-a' }), env());
    await runHook(session({ hook_event_name: 'Stop', last_assistant_message: 'はい' }), env());
    expect(await waitFor(() => tripSaved() && noFlushInFlight(), Date.now() + SETTLE_MS)).toBe(true);
    const sent = board.fake.calls.filter((call) => call.name === 'post');
    expect(sent.map((call) => String(call.args['body']).split('\n').at(-1))).toEqual(['<sub>session 3c4d5e6f · claude-code · model-a</sub>']);
  });
});

describe('the hook end to end on a repository with commits', () => {
  const turn = async (prompt: string): Promise<void> => {
    await runHook(event({ hook_event_name: 'UserPromptSubmit', prompt }), env());
    await runHook(event({ hook_event_name: 'Stop', last_assistant_message: `${prompt} 済み` }), env());
    expect(await waitFor(() => tripSaved() && noFlushInFlight(), Date.now() + SETTLE_MS)).toBe(true);
  };

  it('labels each post with the branch and commit of its turn', async () => {
    gitIn(dirs.repo, ['checkout', '-q', '-b', 'trunk']);
    const sha = commitIn(dirs.repo, 'first');
    await turn('trunk の作業');
    const sent = board.fake.calls.filter((call) => call.name === 'post');
    expect(sent.map((call) => String(call.args['body']).split('\n').at(-1))).toEqual([`<sub>session sess-e2e · claude-code · unknown · trunk@${sha}</sub>`]);
  });

  it('leaves out at session start the posts of another branch that HEAD has not merged', async () => {
    gitIn(dirs.repo, ['checkout', '-q', '-b', 'trunk']);
    commitIn(dirs.repo, 'first');
    await turn('trunk の作業');
    gitIn(dirs.repo, ['checkout', '-q', '-b', 'feat/open']);
    commitIn(dirs.repo, 'open');
    await turn('feat の作業');
    gitIn(dirs.repo, ['checkout', '-q', 'trunk']);
    const started = await runHook(event({ hook_event_name: 'SessionStart', source: 'startup' }), env());
    expect(started.stdout).toContain('trunk の作業');
    expect(started.stdout).not.toContain('feat の作業');
    gitIn(dirs.repo, ['checkout', '-q', 'feat/open']);
    const onFeat = await runHook(event({ hook_event_name: 'SessionStart', source: 'startup' }), env());
    expect(onFeat.stdout).toContain('trunk の作業');
    expect(onFeat.stdout).toContain('feat の作業');
  });
});

const LOGIN_SCRIPT = fileURLToPath(new URL('./login.ts', import.meta.url));

describe('the hook end to end through a fake Portal', () => {
  const portal = { fake: fakePortal(fakeBoard()), port: 0 };
  beforeEach(async () => {
    portal.fake = fakePortal(board.fake);
    portal.port = await listen(portal.fake.server);
  });
  afterEach(async () => {
    await close(portal.fake.server);
  });

  const portalURL = (): string => `http://127.0.0.1:${portal.port}/mcp`;
  const portalEnv = () => ({ ...env(), BOT2CH_PORTAL_URL: portalURL() });
  const spoolNames = (): readonly string[] => (existsSync(join(dirs.data, 'spool')) ? readdirSync(join(dirs.data, 'spool')) : []);
  const parked = (): boolean => spoolNames().some((name) => name.startsWith('pending-')) && noFlushInFlight();
  const spoolText = (): string =>
    spoolNames()
      .map((name) => readFileSync(join(dirs.data, 'spool', name), 'utf8'))
      .join('\n');
  const login = () =>
    savePortalAuth(nodeFS, authFileOf(dirs.home), {
      resource: portalURL(),
      issuer: 'http://127.0.0.1',
      tokenEndpoint: 'http://127.0.0.1/token',
      revocationEndpoint: null,
      clientID: 'client-e2e',
      accessToken: PORTAL_TOKEN,
      refreshToken: null,
      expiresAtMS: Date.now() + 24 * 60 * 60_000,
    });

  it('asks for a login, keeps the turn while logged out, and posts it through the Portal after the login', async () => {
    const started = await runHook(event({ hook_event_name: 'SessionStart', source: 'startup' }), portalEnv());
    expect(started).toEqual({ code: 0, stdout: `${loginNotice('notLoggedIn', LOGIN_SCRIPT, portalURL())}\n${SECRET_NOTICE}\n` });

    const before = 'ログイン前の依頼';
    expect(await runHook(event({ hook_event_name: 'UserPromptSubmit', prompt: before }), portalEnv())).toEqual({ code: 0, stdout: '' });
    expect(await runHook(event({ hook_event_name: 'Stop', last_assistant_message: 'はい' }), portalEnv())).toEqual({ code: 0, stdout: '' });
    expect(await waitFor(parked, Date.now() + SETTLE_MS)).toBe(true);
    expect(portal.fake.hits).toEqual([]);
    expect(board.fake.calls).toEqual([]);

    expect(await login()).toEqual({ ok: true, value: undefined });
    const after = 'ログイン後の依頼';
    const transcript = join(dirs.data, 'transcript.jsonl');
    writeFileSync(transcript, '');
    expect(await runHook(event({ hook_event_name: 'UserPromptSubmit', prompt: after, transcript_path: transcript }), portalEnv())).toEqual({ code: 0, stdout: '' });
    expect(spoolText()).toContain(after);
    expect(spoolText()).not.toContain(PORTAL_TOKEN);
    appendFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: join(dirs.repo, 'src', 'portal.ts') } }] } })}\n`);
    expect(await runHook(event({ hook_event_name: 'Stop', last_assistant_message: 'はい', transcript_path: transcript }), portalEnv())).toEqual({ code: 0, stdout: '' });
    expect(await waitFor(() => tripSaved() && noFlushInFlight() && spoolNames().length === 0, Date.now() + SETTLE_MS)).toBe(true);

    expect(portal.fake.hits.filter((hit) => hit.method === 'tools/call').map((hit) => hit.name)).toContain('bot2ch_post');
    const bodies = board.fake.calls.filter((call) => ['post', 'create_thread'].includes(call.name)).map((call) => String(call.args['body']));
    expect(bodies.join('\n')).toContain(before);
    expect(bodies.join('\n')).toContain(after);
    expect(bodies.join('\n')).toContain('`src/portal.ts`');
    expect(bodies.join('\n')).not.toContain(PORTAL_TOKEN);

    const again = await runHook(event({ hook_event_name: 'SessionStart', source: 'startup' }), portalEnv());
    expect(again.code).toBe(0);
    expect(again.stdout).toContain(after);
    expect(again.stdout).not.toContain('ログインしていません');
    expect(again.stdout).not.toContain(PORTAL_TOKEN);
  }, 60_000);
});
