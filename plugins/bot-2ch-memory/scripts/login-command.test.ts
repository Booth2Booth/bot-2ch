import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { authorizationEndpointProblem, LOGIN_TIMEOUT_MS, parseCommand, runLoginCommand, statusOf, type LoginDeps } from './login-command.ts';
import { createFakeOAuth, FAKE_ENDPOINTS, FAKE_ISSUER, FAKE_PORTAL_URL, type FakeOAuth } from './oauth.fixture.ts';
import { listenForCallback, type CallbackError, type CallbackListener } from './oauth-callback.ts';
import { authFileOf, savePortalAuth, type PortalAuth } from './oauth-store.ts';
import { err, ok, type Result } from './result.ts';
import { configFileOf } from './runtime.ts';

const NOW_MS = 1_800_000_000_000;
const NOT_SET = 'bot-2ch-memory: portal_url が設定されていません。--portal-url <Portal の MCP URL> を付けるか、BOT2CH_PORTAL_URL か ~/.config/bot-2ch/memory.json の portalURL に書いてください';
const USAGE = '使い方: node login.ts <login|status|logout> [--portal-url <Portal の MCP URL>]';

let homes: readonly string[] = [];
const freshHome = async (): Promise<string> => {
  const home = await mkdtemp(join(tmpdir(), 'bot2ch-login-'));
  homes = [...homes, home];
  return home;
};
afterEach(async () => {
  await Promise.all(homes.map((home) => rm(home, { recursive: true, force: true })));
  homes = [];
});

/** A listener the test answers by hand: the authorize URL exists only once openBrowser runs. */
const fakeListen = () => {
  let resolveCode: (result: Result<string, CallbackError>) => void = () => undefined;
  const code = new Promise<Result<string, CallbackError>>((resolve) => {
    resolveCode = resolve;
  });
  const close = vi.fn<() => void>();
  const listen = vi.fn<LoginDeps['listen']>(async () => ok({ redirectURI: 'http://127.0.0.1:4567/callback', code, close }));
  return { listen, close, answer: (result: Result<string, CallbackError>) => resolveCode(result) };
};

type Harness = {
  readonly deps: LoginDeps;
  readonly printed: () => readonly string[];
  readonly output: () => readonly string[];
  readonly opened: () => readonly URL[];
};

const harness = (home: string, oauth: FakeOAuth, overrides: Partial<LoginDeps>): Harness => {
  let printed: readonly string[] = [];
  let output: readonly string[] = [];
  let opened: readonly URL[] = [];
  const deps: LoginDeps = {
    fs: nodeFS,
    env: {},
    home,
    argv: [],
    fetchFn: oauth.fetchFn,
    now: () => NOW_MS,
    openBrowser: (url) => {
      opened = [...opened, url];
    },
    print: (line) => {
      printed = [...printed, line];
    },
    output: (line) => {
      output = [...output, line];
    },
    listen: fakeListen().listen,
    ...overrides,
  };
  return { deps, printed: () => printed, output: () => output, opened: () => opened };
};

const seededAuth = (oauth: FakeOAuth, overrides: Partial<PortalAuth> = {}): PortalAuth => {
  const tokens = oauth.seed();
  return {
    resource: FAKE_PORTAL_URL,
    issuer: FAKE_ISSUER,
    tokenEndpoint: FAKE_ENDPOINTS.token,
    revocationEndpoint: FAKE_ENDPOINTS.revocation,
    clientID: tokens.clientID,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAtMS: NOW_MS + 900_000,
    ...overrides,
  };
};

const saveAuth = async (home: string, auth: PortalAuth): Promise<string> => {
  const saved = await savePortalAuth(nodeFS, authFileOf(home), auth);
  if (!saved.ok) throw new Error(saved.error.message);
  return readFile(authFileOf(home), 'utf8');
};

const fileOrNull = async (path: string): Promise<string | null> => {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
};

const everything = (h: Harness): string => [...h.printed(), ...h.output()].join('\n');

describe('runLoginCommand: arguments', () => {
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ['no subcommand', []],
    ['an unknown subcommand', ['signin', '--portal-url', FAKE_PORTAL_URL]],
    ['an unknown flag', ['status', '--verbose', '--portal-url', FAKE_PORTAL_URL]],
    ['two subcommands', ['status', 'login', '--portal-url', FAKE_PORTAL_URL]],
  ];

  it.each(cases)('prints the usage and exits 1 on %s, before looking for a portal_url', async (_name, argv) => {
    const oauth = createFakeOAuth();
    const h = harness(await freshHome(), oauth, { argv });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual([USAGE]);
    expect(h.output()).toEqual([]);
    expect(oauth.requests()).toEqual([]);
  });

  it.each([['login'], ['status']])('exits 1 on %s when no portal_url is set anywhere', async (command) => {
    const oauth = createFakeOAuth();
    const h = harness(await freshHome(), oauth, { argv: [command] });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual([NOT_SET]);
    expect(oauth.requests()).toEqual([]);
  });

  it('reads --portal-url=<url> too', async () => {
    const h = harness(await freshHome(), createFakeOAuth(), { argv: ['status', `--portal-url=${FAKE_PORTAL_URL}`] });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(JSON.parse(h.output()[0] ?? '')).toMatchObject({ portalURL: FAKE_PORTAL_URL });
  });

  it('reads the portal URL from BOT2CH_PORTAL_URL', async () => {
    const h = harness(await freshHome(), createFakeOAuth(), { argv: ['status'], env: { BOT2CH_PORTAL_URL: `${FAKE_PORTAL_URL}/` } });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(JSON.parse(h.output()[0] ?? '')).toMatchObject({ portalURL: FAKE_PORTAL_URL });
  });

  it('reads the portal URL from memory.json under the given home', async () => {
    const home = await freshHome();
    await mkdir(join(home, '.config', 'bot-2ch'), { recursive: true });
    await writeFile(configFileOf(home), JSON.stringify({ portalURL: FAKE_PORTAL_URL }));
    const h = harness(home, createFakeOAuth(), { argv: ['status'] });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(JSON.parse(h.output()[0] ?? '')).toMatchObject({ portalURL: FAKE_PORTAL_URL });
  });
});

describe('parseCommand: a --portal-url single-quoted on cmd.exe', () => {
  const flagOf = (value: string): string | null | undefined => parseCommand(['status', '--portal-url', value])?.portalURLFlag;

  it.each([
    ['one surrounding pair taken off', "'https://portal.example.com/mcp'", 'https://portal.example.com/mcp'],
    ['a quote inside kept', "https://a.example.com/it's", "https://a.example.com/it's"],
    ['only the outer pair taken off', "'https://a.example.com/it's'", "https://a.example.com/it's"],
    ['a lone quote kept, as it is no pair', "'", "'"],
    ['a quote only at the start kept', "'https://a.example.com/mcp", "'https://a.example.com/mcp"],
    ['a quote only at the end kept', "https://a.example.com/mcp'", "https://a.example.com/mcp'"],
    ['an empty pair read as empty', "''", ''],
  ])('reads %s', (_name, value, expected) => {
    expect(flagOf(value)).toBe(expected);
  });

  it('asks about the unquoted URL', async () => {
    const h = harness(await freshHome(), createFakeOAuth(), { argv: ['status', '--portal-url', `'${FAKE_PORTAL_URL}'`] });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(JSON.parse(h.output()[0] ?? '')).toMatchObject({ portalURL: FAKE_PORTAL_URL });
  });

  it("reads '' as not set", async () => {
    const oauth = createFakeOAuth();
    const h = harness(await freshHome(), oauth, { argv: ['login', '--portal-url', "''"] });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual([NOT_SET]);
    expect(oauth.requests()).toEqual([]);
  });
});

describe('runLoginCommand: login', () => {
  const loginArgv = ['login', '--portal-url', FAKE_PORTAL_URL];

  it('opens and prints the same authorize URL, then saves the tokens once the code comes back', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    const listener = fakeListen();
    let code = '';
    const h = harness(home, oauth, {
      argv: loginArgv,
      listen: listener.listen,
      openBrowser: (url) => {
        code = oauth.approve(url);
        listener.answer(ok(code));
      },
    });
    const printedURLs = (): readonly string[] => h.printed().filter((line) => line.startsWith(FAKE_ENDPOINTS.authorization));
    const opened = vi.spyOn(h.deps, 'openBrowser');

    expect(await runLoginCommand(h.deps)).toBe(0);

    const url = opened.mock.calls[0]?.[0];
    expect(opened).toHaveBeenCalledOnce();
    expect(printedURLs()).toEqual([url?.href]);
    expect(h.printed()).toEqual(['ブラウザでログインしてください。開かないときは次の URL を開いてください（5 分待ちます）:', url?.href]);
    expect(url?.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4567/callback');
    expect(listener.listen).toHaveBeenCalledExactlyOnceWith(url?.searchParams.get('state'), LOGIN_TIMEOUT_MS);
    expect(LOGIN_TIMEOUT_MS).toBe(300_000);
    const [issued] = oauth.issued();
    expect(JSON.parse((await fileOrNull(authFileOf(home))) ?? 'null')).toEqual({
      resource: FAKE_PORTAL_URL,
      issuer: FAKE_ISSUER,
      tokenEndpoint: FAKE_ENDPOINTS.token,
      revocationEndpoint: FAKE_ENDPOINTS.revocation,
      clientID: issued?.clientID,
      accessToken: issued?.accessToken,
      refreshToken: issued?.refreshToken,
      expiresAtMS: NOW_MS + 900_000,
    });
    expect(h.output()).toEqual([`ログインしました（${FAKE_PORTAL_URL}）`]);
    expect(listener.close).toHaveBeenCalled();
    const verifier = new URLSearchParams(oauth.requestsTo('token')[0]?.body).get('code_verifier') ?? '';
    for (const secret of [issued?.accessToken ?? '', issued?.refreshToken ?? '', code, verifier]) {
      expect(secret).not.toBe('');
      expect(everything(h)).not.toContain(secret);
    }
  });

  it('sends a fresh state each time', async () => {
    const states = async (): Promise<string | null> => {
      const listener = fakeListen();
      const h = harness(await freshHome(), createFakeOAuth(), { argv: loginArgv, listen: listener.listen, openBrowser: () => listener.answer(err({ kind: 'timeout' })) });
      await runLoginCommand(h.deps);
      return listener.listen.mock.calls[0]?.[0] ?? null;
    };
    const first = await states();
    const second = await states();
    expect(first).toMatch(/^[\w-]{43}$/);
    expect(second).not.toBe(first);
  });

  it('logs in over the real 127.0.0.1 listener', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    const h = harness(home, oauth, {
      argv: loginArgv,
      listen: listenForCallback,
      openBrowser: (url) => {
        const callback = new URL(url.searchParams.get('redirect_uri') ?? '');
        callback.search = new URLSearchParams({ code: oauth.approve(url), state: url.searchParams.get('state') ?? '' }).toString();
        void fetch(callback);
      },
    });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(JSON.parse((await fileOrNull(authFileOf(home))) ?? 'null')).toMatchObject({ accessToken: oauth.issued()[0]?.accessToken });
  });

  it('goes on past a callback with a wrong state, and logs in with the genuine one', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    let forgedStatus = 0;
    const h = harness(home, oauth, {
      argv: loginArgv,
      listen: listenForCallback,
      openBrowser: (url) => {
        const redirectURI = url.searchParams.get('redirect_uri') ?? '';
        const callback = (state: string): string => `${redirectURI}?${new URLSearchParams({ code: oauth.approve(url), state }).toString()}`;
        const answerTwice = async (): Promise<void> => {
          forgedStatus = (await fetch(callback('forged'))).status;
          await fetch(callback(url.searchParams.get('state') ?? ''));
        };
        void answerTwice();
      },
    });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(forgedStatus).toBe(400);
    expect(JSON.parse((await fileOrNull(authFileOf(home))) ?? 'null')).toMatchObject({ accessToken: oauth.issued()[0]?.accessToken });
  });

  describe('a failed login leaves the earlier portal.json as it was and closes the port (Review Focus 5)', () => {
    type Answer = (callback: URL, url: URL, oauth: FakeOAuth) => Promise<Response> | null;
    const cases: readonly (readonly [string, Answer, number, string])[] = [
      [
        'a denial',
        (callback, url) => {
          callback.search = new URLSearchParams({ error: 'access_denied', state: url.searchParams.get('state') ?? '' }).toString();
          return fetch(callback);
        },
        5_000,
        'bot-2ch-memory: ログインが許可されませんでした（access_denied）',
      ],
      ['no answer in time', () => null, 50, 'bot-2ch-memory: 5 分のうちにログインが終わりませんでした'],
    ];

    it.each(cases)('%s', async (_name, answer, timeoutMS, message) => {
      const home = await freshHome();
      const oauth = createFakeOAuth();
      const before = await saveAuth(home, seededAuth(oauth));
      let listeners: readonly CallbackListener[] = [];
      let pages: readonly Promise<Response>[] = [];
      const h = harness(home, oauth, {
        argv: loginArgv,
        listen: async (state) => {
          const listener = await listenForCallback(state, timeoutMS);
          if (listener.ok) listeners = [...listeners, listener.value];
          return listener;
        },
        openBrowser: (url) => {
          const page = answer(new URL(url.searchParams.get('redirect_uri') ?? ''), url, oauth);
          if (page !== null) pages = [...pages, page];
        },
      });

      expect(await runLoginCommand(h.deps)).toBe(1);

      expect(await fileOrNull(authFileOf(home))).toBe(before);
      expect(h.printed().at(-1)).toBe(message);
      expect(h.output()).toEqual([]);
      expect(oauth.requestsTo('token')).toEqual([]);
      const redirectURI = listeners[0]?.redirectURI ?? '';
      await expect(fetch(redirectURI, { signal: AbortSignal.timeout(2_000) })).rejects.toThrow('fetch failed');
      const [page] = pages;
      if (page === undefined) return;
      const response = await page;
      expect(response.status).toBe(400);
      expect(await response.text()).toContain('<h1>ログインできませんでした</h1>');
    });
  });

  it('leaves the earlier login when the code exchange is refused, and closes the listener', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    const before = await saveAuth(home, seededAuth(oauth));
    oauth.intercept('token', async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    const listener = fakeListen();
    const h = harness(home, oauth, { argv: loginArgv, listen: listener.listen, openBrowser: (url) => listener.answer(ok(oauth.approve(url))) });

    expect(await runLoginCommand(h.deps)).toBe(1);

    expect(await fileOrNull(authFileOf(home))).toBe(before);
    expect(h.printed().at(-1)).toBe('bot-2ch-memory: 認可サーバーに断られました（400 invalid_grant）');
    expect(listener.close).toHaveBeenCalled();
  });

  // Every way a server's text reaches the terminal: shown as one line of plain characters, and cut.
  const NASTY = '\u001b[2J\u009b1mok\r\nbot-2ch-memory: \u202eforged\u007f';
  const PLAIN = '[2J1mokbot-2ch-memory: forged';

  it.each<[string, (oauth: FakeOAuth) => void, string]>([
    ['a refused registration', (oauth) => oauth.intercept('registration', async () => Response.json({ error: NASTY }, { status: 400 })), `認可サーバーに断られました（400 ${PLAIN}）`],
    [
      'an issuer',
      (oauth) => oauth.intercept('resourceMetadata', async () => Response.json({ resource: FAKE_PORTAL_URL, authorization_servers: [NASTY] })),
      `Portal の OAuth の設定を読めませんでした（the authorization server ${PLAIN} is not https）`,
    ],
    [
      'a failed request',
      (oauth) =>
        oauth.intercept('portal', async () => {
          throw new TypeError(NASTY);
        }),
      `Portal か認可サーバーに届きませんでした（${PLAIN}）`,
    ],
  ])('prints the text of %s without its control characters', async (_name, plant, message) => {
    const oauth = createFakeOAuth();
    plant(oauth);
    const h = harness(await freshHome(), oauth, { argv: loginArgv });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual([`bot-2ch-memory: ${message}`]);
  });

  it('prints the error of a denied callback without its control characters', async () => {
    const listener = fakeListen();
    const h = harness(await freshHome(), createFakeOAuth(), { argv: loginArgv, listen: listener.listen, openBrowser: () => listener.answer(err({ kind: 'denied', error: NASTY })) });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed().at(-1)).toBe(`bot-2ch-memory: ログインが許可されませんでした（${PLAIN}）`);
  });

  it.each<[string, (oauth: FakeOAuth) => void, string]>([
    ['refusal', (oauth) => oauth.intercept('registration', async () => Response.json({ error: 'x'.repeat(100_000) }, { status: 400 })), `認可サーバーに断られました（400 ${'x'.repeat(200)}…）`],
    [
      'failure',
      (oauth) =>
        oauth.intercept('portal', async () => {
          throw new TypeError('x'.repeat(100_000));
        }),
      `Portal か認可サーバーに届きませんでした（${'x'.repeat(200)}…）`,
    ],
    [
      'issuer',
      (oauth) => oauth.intercept('resourceMetadata', async () => Response.json({ resource: FAKE_PORTAL_URL, authorization_servers: ['x'.repeat(100_000)] })),
      `Portal の OAuth の設定を読めませんでした（the authorization server ${'x'.repeat(200 - 'the authorization server '.length)}…）`,
    ],
  ])('cuts a long %s to 200 characters', async (_name, plant, message) => {
    const oauth = createFakeOAuth();
    plant(oauth);
    const h = harness(await freshHome(), oauth, { argv: loginArgv });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual([`bot-2ch-memory: ${message}`]);
  });

  it('cuts the error of a denied callback to 200 characters', async () => {
    const listener = fakeListen();
    const h = harness(await freshHome(), createFakeOAuth(), { argv: loginArgv, listen: listener.listen, openBrowser: () => listener.answer(err({ kind: 'denied', error: 'x'.repeat(201) })) });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed().at(-1)).toBe(`bot-2ch-memory: ログインが許可されませんでした（${'x'.repeat(200)}…）`);
  });

  it('cuts any line at 4096 characters, a login URL with an endless client_id too', async () => {
    const oauth = createFakeOAuth();
    oauth.intercept('registration', async () => Response.json({ client_id: 'x'.repeat(100_000) }));
    const listener = fakeListen();
    const h = harness(await freshHome(), oauth, { argv: loginArgv, listen: listener.listen, openBrowser: () => listener.answer(err({ kind: 'timeout' })) });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()[1]).toMatch(/^https:.{4090}…$/);
  });

  it('names a refusal that carries no error code', async () => {
    const oauth = createFakeOAuth();
    oauth.intercept('registration', async () => new Response('', { status: 400 }));
    const h = harness(await freshHome(), oauth, { argv: loginArgv });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual(['bot-2ch-memory: 認可サーバーに断られました（400）']);
  });

  it('closes the listener when the client registration fails, before opening anything', async () => {
    const oauth = createFakeOAuth();
    oauth.intercept('registration', async () => new Response('', { status: 503 }));
    const listener = fakeListen();
    const h = harness(await freshHome(), oauth, { argv: loginArgv, listen: listener.listen });

    expect(await runLoginCommand(h.deps)).toBe(1);

    expect(h.printed()).toEqual([`bot-2ch-memory: Portal か認可サーバーに届きませんでした（${FAKE_ENDPOINTS.registration} answered 503）`]);
    expect(h.opened()).toEqual([]);
    expect(listener.close).toHaveBeenCalledOnce();
  });

  describe('an authorization endpoint it will not open', () => {
    const cases: readonly (readonly [string, string, string])[] = [
      ['javascript:', 'javascript:alert(1)', 'https ではない'],
      ['file:', 'file:///etc/passwd', 'https ではない'],
      ['a custom scheme', 'myapp://authorize', 'https ではない'],
      ['plain http off loopback', 'http://example.cloudflareaccess.com/authorize', 'https ではない'],
      ['not a URL', 'not a url', 'https ではない'],
      ['another origin', 'https://evil.example.com/authorize', 'issuer と別の origin'],
    ];

    it.each(cases)('refuses %s before registering, listening or opening anything', async (_name, endpoint, reason) => {
      const oauth = createFakeOAuth();
      oauth.intercept('authorizationServerMetadata', async (_request, next) => Response.json({ ...Object(await (await next()).json()), authorization_endpoint: endpoint }));
      const listener = fakeListen();
      const h = harness(await freshHome(), oauth, { argv: loginArgv, listen: listener.listen });

      expect(await runLoginCommand(h.deps)).toBe(1);

      expect(h.printed()).toEqual([`bot-2ch-memory: 認可サーバーの authorization_endpoint が${reason}ので開きません`]);
      expect(h.opened()).toEqual([]);
      expect(listener.listen).not.toHaveBeenCalled();
      expect(oauth.requestsTo('registration')).toEqual([]);
    });
  });

  it('stops before listening when discovery fails', async () => {
    const listener = fakeListen();
    const h = harness(await freshHome(), createFakeOAuth({ codeChallengeMethods: ['plain'] }), { argv: loginArgv, listen: listener.listen });

    expect(await runLoginCommand(h.deps)).toBe(1);

    expect(h.printed()).toEqual([`bot-2ch-memory: Portal の OAuth の設定を読めませんでした（${FAKE_ISSUER} does not support S256）`]);
    expect(listener.listen).not.toHaveBeenCalled();
  });

  it('says so when the listener cannot open', async () => {
    const oauth = createFakeOAuth();
    const h = harness(await freshHome(), oauth, { argv: loginArgv, listen: async () => err({ kind: 'listen', message: '127.0.0.1: EACCES' }) });

    expect(await runLoginCommand(h.deps)).toBe(1);

    expect(h.printed()).toEqual(['bot-2ch-memory: ログインの受け口を開けませんでした（127.0.0.1: EACCES）']);
    expect(oauth.requestsTo('registration')).toEqual([]);
  });

  it('names a callback without a code', async () => {
    const listener = fakeListen();
    const h = harness(await freshHome(), createFakeOAuth(), { argv: loginArgv, listen: listener.listen, openBrowser: () => listener.answer(err({ kind: 'codeMissing' })) });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed().at(-1)).toBe('bot-2ch-memory: ログインの応答に code がありませんでした');
  });

  it('exits 1 when the tokens cannot be saved, and prints no token', async () => {
    const home = await freshHome();
    await writeFile(join(home, '.config'), 'not a directory');
    const oauth = createFakeOAuth();
    const listener = fakeListen();
    const h = harness(home, oauth, { argv: loginArgv, listen: listener.listen, openBrowser: (url) => listener.answer(ok(oauth.approve(url))) });

    expect(await runLoginCommand(h.deps)).toBe(1);

    expect(h.printed().at(-1)).toMatch(/^bot-2ch-memory: ログインの結果を保存できませんでした（.+portal\.json: E[A-Z]+）$/);
    expect(h.output()).toEqual([]);
    expect(everything(h)).not.toContain(oauth.issued()[0]?.accessToken);
  });
});

describe('runLoginCommand: status', () => {
  const statusArgv = ['status', '--portal-url', FAKE_PORTAL_URL];

  it('prints one JSON line without a token value and sends nothing', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    const auth = seededAuth(oauth);
    await saveAuth(home, auth);
    const requestsBefore = oauth.requests().length;
    const h = harness(home, oauth, { argv: statusArgv });

    expect(await runLoginCommand(h.deps)).toBe(0);

    expect(h.output()).toHaveLength(1);
    expect(JSON.parse(h.output()[0] ?? '')).toEqual({ portalURL: FAKE_PORTAL_URL, loggedIn: true, accessTokenExpiresAt: new Date(NOW_MS + 900_000).toISOString(), hasRefreshToken: true });
    expect(h.printed()).toEqual([]);
    expect(everything(h)).not.toContain(auth.accessToken);
    expect(everything(h)).not.toContain(auth.refreshToken);
    expect(everything(h)).not.toContain(auth.clientID);
    expect(oauth.requests()).toHaveLength(requestsBefore);
  });

  it('reads a portal.json for another Portal as logged out', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    await saveAuth(home, seededAuth(oauth, { resource: 'https://other.example.com/mcp' }));
    const h = harness(home, oauth, { argv: statusArgv });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(JSON.parse(h.output()[0] ?? '')).toEqual({ portalURL: FAKE_PORTAL_URL, loggedIn: false, hasRefreshToken: false });
  });
});

describe('authorizationEndpointProblem', () => {
  const ISSUER = 'https://example.cloudflareaccess.com';
  const cases: readonly (readonly [string, string, string | null])[] = [
    ['https://example.cloudflareaccess.com/cdn-cgi/access/oauth/authorization', ISSUER, null],
    ['http://127.0.0.1:8787/authorize', 'http://127.0.0.1:8787', null],
    ['http://localhost:8787/authorize', 'http://localhost:8787', null],
    ['http://[::1]:8787/authorize', 'http://[::1]:8787', null],
    ['http://portal.example.com/authorize', 'http://portal.example.com', 'https ではない'],
    ['ws://127.0.0.1:8787/authorize', 'ws://127.0.0.1:8787', 'https ではない'],
    ['https://example.cloudflareaccess.com:8443/authorize', ISSUER, 'issuer と別の origin'],
    ['https://example.cloudflareaccess.com/authorize', 'not a url', 'issuer と別の origin'],
  ];

  it.each(cases)('%s under %s', (endpoint, issuer, expected) => {
    expect(authorizationEndpointProblem(endpoint, issuer)).toBe(expected);
  });
});

describe('statusOf', () => {
  const auth: PortalAuth = {
    resource: FAKE_PORTAL_URL,
    issuer: FAKE_ISSUER,
    tokenEndpoint: FAKE_ENDPOINTS.token,
    revocationEndpoint: null,
    clientID: 'client-1',
    accessToken: 'access-1',
    refreshToken: null,
    expiresAtMS: null,
  };

  it('is logged out with no file', () => {
    expect(statusOf(FAKE_PORTAL_URL, null)).toEqual({ portalURL: FAKE_PORTAL_URL, loggedIn: false, hasRefreshToken: false });
  });

  it('leaves the expiry out when the token has none, and says there is no refresh token', () => {
    expect(statusOf(FAKE_PORTAL_URL, auth)).toEqual({ portalURL: FAKE_PORTAL_URL, loggedIn: true, hasRefreshToken: false });
  });

  it('writes the expiry as an ISO time', () => {
    expect(statusOf(FAKE_PORTAL_URL, { ...auth, expiresAtMS: 0 })).toEqual({ portalURL: FAKE_PORTAL_URL, loggedIn: true, accessTokenExpiresAt: '1970-01-01T00:00:00.000Z', hasRefreshToken: false });
  });
});

describe('runLoginCommand: logout', () => {
  it('revokes the refresh token once and removes the file', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    const auth = seededAuth(oauth);
    await saveAuth(home, auth);
    const h = harness(home, oauth, { argv: ['logout'] });

    expect(await runLoginCommand(h.deps)).toBe(0);

    expect(oauth.revoked()).toEqual([auth.refreshToken]);
    expect(new URLSearchParams(oauth.requestsTo('revocation')[0]?.body).get('client_id')).toBe(auth.clientID);
    expect(await fileOrNull(authFileOf(home))).toBeNull();
    expect(h.output()).toEqual(['ログアウトしました']);
    expect(everything(h)).not.toContain(auth.refreshToken);
  });

  it('removes the file even when the revocation answers 500', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    const auth = seededAuth(oauth);
    await saveAuth(home, auth);
    oauth.intercept('revocation', async () => new Response('', { status: 500 }));
    const h = harness(home, oauth, { argv: ['logout'] });

    expect(await runLoginCommand(h.deps)).toBe(0);

    expect(oauth.requestsTo('revocation')).toHaveLength(1);
    expect(await fileOrNull(authFileOf(home))).toBeNull();
    expect(h.printed()).toEqual([`bot-2ch-memory: refresh token を無効にできませんでした（Portal か認可サーバーに届きませんでした（${FAKE_ENDPOINTS.revocation} answered 500））。ファイルは消します`]);
    expect(h.output()).toEqual(['ログアウトしました']);
    expect(everything(h)).not.toContain(auth.refreshToken);
  });

  it('prints the error of a refused revocation without its control characters', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    await saveAuth(home, seededAuth(oauth));
    oauth.intercept('revocation', async () => Response.json({ error: '\u001b]0;x\u0007y' }, { status: 400 }));
    const h = harness(home, oauth, { argv: ['logout'] });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(h.printed()).toEqual(['bot-2ch-memory: refresh token を無効にできませんでした（認可サーバーに断られました（400 ]0;xy））。ファイルは消します']);
  });

  it.each([
    ['no revocation endpoint', { revocationEndpoint: null }],
    ['no refresh token', { refreshToken: null }],
  ])('sends nothing with %s and still removes the file', async (_name, overrides) => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    await saveAuth(home, seededAuth(oauth, overrides));
    const h = harness(home, oauth, { argv: ['logout'] });

    expect(await runLoginCommand(h.deps)).toBe(0);

    expect(oauth.requests()).toEqual([]);
    expect(h.printed()).toEqual([]);
    expect(await fileOrNull(authFileOf(home))).toBeNull();
  });

  it('waits for the revocation before removing the file and saying so', async () => {
    const home = await freshHome();
    const oauth = createFakeOAuth();
    await saveAuth(home, seededAuth(oauth));
    let fileAtRevoke: string | null = null;
    oauth.intercept('revocation', async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      fileAtRevoke = await fileOrNull(authFileOf(home));
      return new Response('', { status: 500 });
    });
    let log: readonly string[] = [];
    const h = harness(home, oauth, {
      argv: ['logout'],
      print: (line) => {
        log = [...log, `print: ${line}`];
      },
      output: (line) => {
        log = [...log, `output: ${line}`];
      },
    });

    expect(await runLoginCommand(h.deps)).toBe(0);

    expect(fileAtRevoke).not.toBeNull();
    expect(log.map((line) => line.split(':')[0])).toEqual(['print', 'output']);
  });

  it('needs no portal_url and says when there was no login', async () => {
    const oauth = createFakeOAuth();
    const h = harness(await freshHome(), oauth, { argv: ['logout'] });
    expect(await runLoginCommand(h.deps)).toBe(0);
    expect(h.output()).toEqual(['ログインしていませんでした']);
    expect(oauth.requests()).toEqual([]);
  });

  it('exits 1 when the file cannot be removed', async () => {
    const home = await freshHome();
    await mkdir(authFileOf(home), { recursive: true });
    const h = harness(home, createFakeOAuth(), { argv: ['logout'] });
    expect(await runLoginCommand(h.deps)).toBe(1);
    expect(h.printed()).toEqual([expect.stringMatching(/^bot-2ch-memory: ログインのファイルを消せませんでした（.+portal\.json: E[A-Z]+）$/)]);
    expect(h.output()).toEqual([]);
  });
});
