# bot-2ch-memory を MCP Portal の OAuth でつなぐ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `bot-2ch-memory` の hook が、service token ではなく、一度ブラウザでログインした MCP Portal の OAuth token（refresh しながら）で板に書き込み、recall できるようにする。

**Architecture:** `plugins/bot-2ch-memory/scripts/` に依存なしの OAuth（discovery・動的 client 登録・PKCE・交換・refresh・revoke）と、Portal 用の MCP client（`initialize` と session の使い回し、401 で 1 回 refresh、404 で 1 回つなぎ直し）を足す。`portal_url` があれば Portal、無ければ今の認証なしの直接接続。ログインは user が実行する `scripts/login.ts` だけが行い、hook は refresh しかしない。

**Tech Stack:** Node 24（`.ts` をそのまま実行）、`fetch` / `node:crypto` / `node:http` / `node:fs`、vitest、mutator、quint

**Spec:** `docs/superpowers/specs/2026-12-21-memory-portal-oauth-design.md`

## Global Constraints

- `plugins/*/scripts/` は npm パッケージを import しない（`node:` と同じ dir の `.ts` だけ）。Node 24 がそのまま実行できる構文だけを使う（enum・namespace・parameter property を使わない）
- エラーは `scripts/result.ts` の `Result` で返す。throw する API（`fetch`・`JSON.parse`・fs）は境界で `fromPromise` / `fromThrowable` に包む
- token・refresh token・code・code verifier・client の登録情報の値を、ログ・stdout・recall の文・エラーメッセージ・テストの期待値に出さない（テストは「store に入れた値と一致するか」「出力に含まれないか」だけを見る）
- tracked なファイルとテストに本物の URL・domain・client ID を書かない。例は `https://portal.example.com/mcp`・`https://example.cloudflareaccess.com`・`https://bbs.example.com`
- ファイル名は kebab-case、識別子は acronym を大文字（`portalURL`・`MCPClient`・`createPKCEPair`・`threadID`）。`OAuth` はこの綴りのまま
- 保存先: `~/.config/bot-2ch/auth/portal.json`（dir `0o700`、file `0o600`、`<file>.tmp` に書いて rename）。session は `<dataDir>/portal-session.json`
- 既定値: `tool_prefix` = `bot2ch_`、期限の余裕 `EXPIRY_MARGIN_MS = 60_000`、ログインの待ち時間 `LOGIN_TIMEOUT_MS = 5 * 60_000`、`SESSION_START_STOP_MS = 8000`（今は 5000）、`RECALL_TIMEOUT_MS = 3500`（今は 2000。1 回の call 全体の締め切り）、hook の timeout（`hooks.json`）は今のまま
- 新しいプロセスの入口 `scripts/login.ts` は `mutator.config.json` の `exclude` に足し、e2e で確かめる
- TDD は Red を必ず見る。hook・flush-child の配線のように後から書くと最初から Green になるテストは、実装を一時的に壊して落ちることを確かめ、報告に書く
- 各 task の終わりに `pnpm lint && pnpm typecheck && pnpm test` を通す。commit は user の了承を得てから（`CLAUDE.md`）。commit の step は「了承を得たら commit」と読む
- subagent に読ませる rule: `coding-rules` `testing` `tdd` `function-style` `functional-programming` `early-return` `naming` `acronym-casing` `typescript` `async-error-handling` `idempotent-cleanup` `colocation`。skill: `modeling-errors-as-classes` は使わない（この dir は判別 union の `ToolError` に揃える）

## Review Focus

1. **形の違う・古い・別の Portal の `portal.json`**（手で壊した、`resource` が今の `portal_url` と違う）→ 「未ログイン」として扱い、hook は落ちず、recall に案内が出る（Task 2・Task 7 にテスト）
2. **期限内の token なのに Portal が 401**（Access で grant を取り消した）→ refresh を 1 回だけ試し、それでも 401 なら `unauthorized`。refresh と呼び出しをくり返さない（Task 6 にテスト）
3. **別のプロセスが先に refresh していた** → 読み直した token を使い、2 回目の refresh を送らない（Task 4 にテスト）
4. **保存した session が失効・別の Portal のもの** → 404 で 1 回だけ `initialize` し直して呼び直す。`portal_url` が違う session は使わない（Task 5・Task 6 にテスト）
5. **ログインの callback で state が違う・拒否された・時間切れ** → 何も保存せず、前のログインがそのまま残る。受け口の port は閉じる（Task 3・Task 8 にテスト）

---

### Task 0: worktree を切る

- [ ] **Step 1:** `git -C <repo> fetch origin main` → `git -C <repo> worktree add .worktrees/memory-portal-oauth -b feat/memory-portal-oauth origin/main`（`.claude/rules/git-workflow.md`）。spec と plan は main の作業ツリーにまだ untracked で置いてあるので、worktree にコピーして最初の commit に入れる
- [ ] **Step 2:** subagent には、すべてのコマンドを worktree の絶対パスで実行させる（`git -C <worktree>`、`pnpm -C <worktree>`、PATH に無ければ `mise exec -C <worktree> --`）。別のセッションが同じ repo で issue #23・#25・#26 を直している
- [ ] **Step 3:** #23（`hook.e2e.test.ts` の flaky）の修正が main に入っていれば取り込む

### Task 1: token と session のライフサイクルを quint で書く

**Files:**
- Create: `specs/memory-auth.qnt`

**Interfaces:**
- Produces: hook の側のモデル。状態 `NotLoggedIn | Valid | Expired`（token）、`NoSession | Session(portal) | Stale`（session）、プロセス 2 つ以上が並行に `call` / `refresh` / `reinit` する。user の `login` / `logout` / Access の `revoke`、時間の経過で `Valid → Expired`、refresh token の rotate（古い方は猶予のあいだ通る、という前提を `const GRACE: bool` で切り替えられるようにする）

- [ ] **Step 1:** `specs/memory-auth.qnt` に状態・action・不変条件を書く。不変条件:
  - `hookNeverLogsIn`: hook の action はブラウザを開く・client を登録する遷移を持たない（login は user の action だけ）
  - `storedIsIssued`: 保存されている token は、いつかの refresh か login が実際に返したもの（混ざった・作られた値にならない）。順序の比較は実装に無いので、「最新のもの」までは求めない。`GRACE = true` なら古い方が残っても使えることを `noSpuriousLogout` が守る
  - `boundedRetries`: 1 回の `call` が送る refresh は 1 回まで、`initialize` し直しは 1 回まで
  - `GRACE = true` のとき `noSpuriousLogout`: 並行した refresh で、ログイン済みのまま `NotLoggedIn` にならない
- [ ] **Step 2:** `pnpm spec:typecheck` → 通る
- [ ] **Step 3:** 各不変条件で `pnpm exec quint run specs/memory-auth.qnt --invariant=<inv> --max-steps=30` → `GRACE = true` で反例なし。`GRACE = false` で `noSpuriousLogout` に反例が出ることを確かめる（ロックが要る条件の記録。spec のコメントに 3 行以内で書く）
- [ ] **Step 4:** 了承を得たら commit（`docs(spec): token and session lifecycle of the memory plugin's Portal connection`）

### Task 2: 設定から service token を消し、`portal_url` / `tool_prefix` を足す

**Files:**
- Modify: `plugins/bot-2ch-memory/scripts/config.ts`、`config.test.ts`
- Modify: `plugins/bot-2ch-memory/scripts/runtime.ts`（`configDir` を export）
- Modify: `plugins/bot-2ch-memory/scripts/mcp.ts`（`accessHeaders` を消す）、`mcp.test.ts` の fixture
- Modify: 他のテストの `MemoryConfig` fixture（`clientID` / `clientSecret` を持つもの。`grep -rn clientID plugins/bot-2ch-memory`）
- Modify: `plugins/bot-2ch-memory/.claude-plugin/plugin.json`

**Interfaces:**
- Produces:
  - `MemoryConfig` から `clientID` / `clientSecret` を消し、`portalURL: string | null`、`toolPrefix: string` を足す
  - `export const configDir = (home: string): string`（`runtime.ts`）
  - 読む順: `CLAUDE_PLUGIN_OPTION_PORTAL_URL` → `BOT2CH_PORTAL_URL` → file `portalURL`。`CLAUDE_PLUGIN_OPTION_TOOL_PREFIX` → `BOT2CH_TOOL_PREFIX` → file `toolPrefix` → `'bot2ch_'`。`portalURL` は末尾の `/` を落とす

- [ ] **Step 1: 失敗するテストを書く**（`config.test.ts`）
  - `it('reads portal_url from the plugin option, then the env, then the file')`: 3 か所それぞれで `portalURL === 'https://portal.example.com/mcp'`、末尾 `/` を落とす
  - `it('defaults tool_prefix to bot2ch_ and lets every place override it')`
  - `it('leaves portalURL null without one, for the direct connection')`
  - `it('no longer reads the service token')`: `BOT2CH_CLIENT_ID` などを渡しても結果に `clientID` キーが無い（`expect(config).not.toHaveProperty('clientID')`）
- [ ] **Step 2:** `pnpm vitest run plugins/bot-2ch-memory/scripts/config.test.ts` → FAIL
- [ ] **Step 3:** `resolveConfig` を変える。`mcp.ts` の `accessHeaders` とその呼び出しを消す（直接接続はヘッダーなし）。`mcp.test.ts` の「Access headers」のテストは「直接接続は `CF-Access-*` も `authorization` も送らない」に書き換える
- [ ] **Step 4:** `plugin.json`: `client_id` / `client_secret` を消し、`portal_url`（title `Portal URL`、description `The MCP Server Portal endpoint, such as https://portal.example.com/mcp. When set, the plugin logs in with OAuth (run scripts/login.ts once) instead of connecting to the board directly.`）と `tool_prefix`（description `The prefix the Portal puts on the bot-2ch tools. Defaults to bot2ch_.`）を足す。`url` の description から service token の話を消し「recall のリンクと、portal_url が無いときの直接接続に使う」と書く。`version` を `0.3.0` に
- [ ] **Step 5:** `pnpm lint && pnpm typecheck && pnpm test` → PASS
- [ ] **Step 6:** 了承を得たら commit（`feat(memory)!: drop the Access service token and add portal_url / tool_prefix`）

### Task 3: token の保存（`oauth-store.ts`）

**Files:**
- Create: `plugins/bot-2ch-memory/scripts/oauth-store.ts`、`oauth-store.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PortalAuth = {
    readonly resource: string;            // the Portal MCP URL it was issued for
    readonly issuer: string;
    readonly tokenEndpoint: string;
    readonly revocationEndpoint: string | null;
    readonly clientID: string;
    readonly accessToken: string;
    readonly refreshToken: string | null;
    readonly expiresAtMS: number | null;  // saved time + expires_in * 1000
  };
  export const authFileOf = (home: string): string;                       // <configDir>/auth/portal.json
  export const parsePortalAuth = (text: string): PortalAuth | null;        // misshapen → null
  export const loadPortalAuth = (file: string): Promise<PortalAuth | null>; // missing / broken → null
  export const savePortalAuth = (file: string, auth: PortalAuth): Promise<Result<void, StoreError>>;
  export const removePortalAuth = (file: string): Promise<Result<void, StoreError>>; // missing is ok
  export const isUsableFor = (auth: PortalAuth | null, portalURL: string): auth is PortalAuth; // resource が一致
  export const needsRefresh = (auth: PortalAuth, nowMS: number): boolean;  // expiresAtMS - EXPIRY_MARGIN_MS <= now
  export type StoreError = { readonly kind: 'io'; readonly message: string };  // message に値を入れない
  ```

- [ ] **Step 1: 失敗するテストを書く**
  - `parsePortalAuth`: 表テスト。完全な record → そのまま、`refreshToken` / `expiresAtMS` / `revocationEndpoint` の null、`accessToken` が文字列でない・JSON でない・配列 → `null`
  - `savePortalAuth` → `loadPortalAuth` で同じ値。file の mode が `0o600`、dir が `0o700`（`statSync(...).mode & 0o777`）。`.tmp` が残らない
  - `loadPortalAuth` は無いファイルで `null`、`removePortalAuth` は 2 回呼んでも ok
  - `isUsableFor`: `resource` が `https://portal.example.com/mcp` で、引数が別の URL なら `false`、`null` なら `false`（Review Focus 1）
  - `needsRefresh`: `expiresAtMS = now + 60_000` → `true`、`now + 60_001` → `false`、`null` → `false`
- [ ] **Step 2:** `pnpm vitest run plugins/bot-2ch-memory/scripts/oauth-store.test.ts` → FAIL
- [ ] **Step 3:** 実装する。`StoreError.message` は path と errno の code だけにする
- [ ] **Step 4:** 同じコマンド → PASS
- [ ] **Step 5:** 了承を得たら commit（`feat(memory): keep the Portal OAuth tokens in ~/.config/bot-2ch/auth`）

### Task 4: OAuth の手順（`oauth-flow.ts`）と refresh の窓口（`access-token.ts`）

**Files:**
- Create: `plugins/bot-2ch-memory/scripts/oauth-flow.ts`、`oauth-flow.test.ts`
- Create: `plugins/bot-2ch-memory/scripts/access-token.ts`、`access-token.test.ts`
- Create: `plugins/bot-2ch-memory/scripts/oauth.fixture.ts`（fake の protected resource・認可サーバー・登録・token・revoke に答える `fetch`。Task 6・8・9 でも使う）

**Interfaces:**
- Consumes: Task 3 の `PortalAuth` ほか
- Produces:
  ```ts
  // oauth-flow.ts
  export type OAuthError =
    | { readonly kind: 'network'; readonly message: string }
    | { readonly kind: 'discovery'; readonly message: string }
    | { readonly kind: 'rejected'; readonly status: number; readonly error: string | null }; // token endpoint の 4xx（invalid_grant など）
  export type Discovery = { readonly issuer: string; readonly authorizationEndpoint: string; readonly tokenEndpoint: string; readonly registrationEndpoint: string; readonly revocationEndpoint: string | null };
  export type TokenSet = { readonly accessToken: string; readonly refreshToken: string | null; readonly expiresIn: number | null };
  export const discover = (portalURL: string, fetchFn: typeof fetch): Promise<Result<Discovery, OAuthError>>;
  export const registerClient = (registrationEndpoint: string, redirectURI: string, fetchFn: typeof fetch): Promise<Result<string /* client_id */, OAuthError>>;
  export const createPKCEPair = (): { readonly verifier: string; readonly challenge: string };   // S256, base64url
  export const authorizationURL = (d: Discovery, p: { clientID: string; redirectURI: string; state: string; challenge: string; resource: string }): URL;
  export const exchangeCode = (d: Discovery, p: { clientID: string; redirectURI: string; code: string; verifier: string; resource: string }, fetchFn: typeof fetch): Promise<Result<TokenSet, OAuthError>>;
  export const refreshTokens = (tokenEndpoint: string, p: { clientID: string; refreshToken: string; resource: string }, fetchFn: typeof fetch): Promise<Result<TokenSet, OAuthError>>;
  export const revokeToken = (revocationEndpoint: string, p: { clientID: string; token: string }, fetchFn: typeof fetch): Promise<Result<void, OAuthError>>;
  export const toPortalAuth = (d: Discovery, clientID: string, resource: string, tokens: TokenSet, nowMS: number): PortalAuth;

  // access-token.ts
  export type TokenSource = {
    readonly current: () => Promise<Result<string, 'notLoggedIn'>>; // 期限が近ければ refresh してから返す
    readonly renew: (rejected: string) => Promise<Result<string, 'notLoggedIn'>>; // 401 を受けた token を渡す
  };
  export const createTokenSource = (deps: { readonly file: string; readonly portalURL: string; readonly fetchFn: typeof fetch; readonly now: () => number; readonly timeoutMS: number }): TokenSource;
  ```
- discovery の順: `portalURL` に token なしで POST し、`WWW-Authenticate` の `resource_metadata` を読む。無ければ `<origin>/.well-known/oauth-protected-resource<path>`。その `authorization_servers[0]` の `/.well-known/oauth-authorization-server`。`code_challenge_methods_supported` に `S256` が無い・`registration_endpoint` が無い → `discovery` エラー
- 登録の body: `{ client_name: 'bot-2ch-memory', redirect_uris: [redirectURI], grant_types: ['authorization_code','refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }`
- authorize と token の両方に `resource=<portalURL>` を付ける（spike で確かめた）
- `renew(rejected)` と `current()` の refresh は、**送る直前にファイルを読み直す**。読み直した `accessToken` が `rejected`（または期限の近い古いもの）と違えば、refresh せずそれを返す。refresh が `rejected` なら `notLoggedIn`。network エラーも `notLoggedIn` にはせず、今の token を返す（呼び出し側の 401 で分かる）
- **書く前にもう一度読む**: refresh の応答を保存する直前にファイルを読み直し、refresh を送る前に読んだ `accessToken` と違えば（別のプロセスの refresh や、user の logout / login が先に書いた）、自分の結果は捨ててファイルの方を使う。refresh のあいだに user がログインし直しても、新しいログインを古い token で上書きしないため（Task 1 の report の concern 2）。テスト: `it('drops its refresh when the file changed while refreshing')` — fake の token endpoint が応答を返す前にファイルを別の login の record に書き換える → ファイルはその record のまま、戻り値もその token

- [ ] **Step 1: 失敗するテストを書く**（`oauth-flow.test.ts`、fake fetch で）
  - `discover`: `resource_metadata` のある 401 → metadata の URL を取りに行く。無い 401 → `https://portal.example.com/.well-known/oauth-protected-resource/mcp`。S256 が無い metadata → `discovery`
  - `registerClient`: 送った body が上の値、201 の `client_id` を返す
  - `createPKCEPair`: `challenge === base64url(sha256(verifier))`、verifier が 43 文字以上
  - `authorizationURL`: query に `response_type=code`・`code_challenge_method=S256`・`resource`・`state`
  - `exchangeCode` / `refreshTokens`: form の body に `grant_type`・`client_id`・`resource`。400 `{"error":"invalid_grant"}` → `{ kind: 'rejected', status: 400, error: 'invalid_grant' }`。エラーの `message` に refresh token の値が含まれない
- [ ] **Step 2: 失敗するテストを書く**（`access-token.test.ts`、一時 dir と fake fetch で）
  - 期限まで余裕のある token → refresh を送らずにそれを返す
  - 期限が近い → refresh し、rotate された refresh token と新しい `expiresAtMS` が保存される
  - `it('uses a token another process saved instead of refreshing again')`: `renew(old)` の前にファイルを別の token に書き換えておく → refresh を 0 回送り、新しい方を返す（Review Focus 3）
  - refresh が 400 → `err('notLoggedIn')`、ファイルは消さない（user の再ログインで上書き）
  - ファイルが無い・`resource` が違う → `err('notLoggedIn')`、fetch を 1 回も呼ばない
- [ ] **Step 3:** `pnpm vitest run plugins/bot-2ch-memory/scripts/oauth-flow.test.ts plugins/bot-2ch-memory/scripts/access-token.test.ts` → FAIL
- [ ] **Step 4:** 実装する（各 fetch に `AbortSignal.timeout(timeoutMS)`）
- [ ] **Step 5:** 同じコマンド → PASS
- [ ] **Step 6:** 了承を得たら commit（`feat(memory): OAuth discovery, registration, PKCE and refresh without dependencies`）

### Task 5: session の使い回し（`portal-session.ts`）

**Files:**
- Create: `plugins/bot-2ch-memory/scripts/portal-session.ts`、`portal-session.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type SessionStore = { readonly load: () => Promise<string | null>; readonly save: (sessionID: string) => Promise<void>; readonly clear: () => Promise<void> };
  export const createFileSessionStore = (dataDir: string, portalURL: string): SessionStore; // <dataDir>/portal-session.json = { portalURL, sessionID }。portalURL が違えば load は null
  export const openSession = (p: { readonly portalURL: string; readonly token: string; readonly fetchFn: typeof fetch; readonly timeoutMS: number }): Promise<Result<string, ToolError>>;
  ```
- `openSession`: `initialize`（`protocolVersion: '2025-06-18'`、`capabilities: {}`、`clientInfo: { name: 'bot-2ch-memory', version: <plugin.json の version> }`）→ 応答の `mcp-session-id` → `notifications/initialized` を同じ session で送る。401 → `{ kind: 'unauthorized', reason: 'notLoggedIn' }`、`mcp-session-id` が無い → `protocol`

- [ ] **Step 1: 失敗するテストを書く**
  - `createFileSessionStore`: save → load で同じ id。別の `portalURL` で作った store の load → `null`（Review Focus 4）。壊れたファイル → `null`。`clear` を 2 回呼んでも投げない
  - `openSession`: 送った順が `initialize` → `notifications/initialized`、2 つ目に `mcp-session-id` と `authorization: Bearer <store の token>` が付く。SSE の応答（`event: message\ndata: {...}`）を読める。401 → `unauthorized`
- [ ] **Step 2:** `pnpm vitest run plugins/bot-2ch-memory/scripts/portal-session.test.ts` → FAIL
- [ ] **Step 3:** 実装する。この task で `mcp.ts` の `ToolError` に `| { readonly kind: 'unauthorized'; readonly reason: 'notLoggedIn' | 'accessBlocked' }` を足し、網羅の `switch` が壊れないよう `flush.ts` の `isTransient` に `case 'unauthorized': return false;` も足す（fatal → 今の `restore` で batch は `pending` に戻る）。`flush.test.ts` の `isTransient` の表に 2 つの reason（どちらも `false`）を足し、Red を見てから足す
- [ ] **Step 4:** 同じコマンド → PASS
- [ ] **Step 5:** 了承を得たら commit（`feat(memory): open and reuse a Portal MCP session`）

### Task 6: Portal 用の MCP client と、直接接続の `unauthorized`

**Files:**
- Modify: `plugins/bot-2ch-memory/scripts/mcp.ts`、`mcp.test.ts`
- Create: `plugins/bot-2ch-memory/scripts/portal-call.ts`、`portal-call.test.ts`

**Interfaces:**
- Consumes: Task 4 の `TokenSource`、Task 5 の `SessionStore` / `openSession`
- Produces:
  ```ts
  export const createDirectClient = (boardURL: string, fetchFn: typeof fetch, timeoutMS: number): MCPClient;   // 今の createMCPClient の中身
  export const createPortalClient = (deps: { readonly portalURL: string; readonly toolPrefix: string; readonly tokens: TokenSource; readonly sessions: SessionStore; readonly fetchFn: typeof fetch; readonly timeoutMS: number }): MCPClient;
  export const createMCPClient = (config: MemoryConfig, deps: { readonly home: string; readonly dataDir: string; readonly fetchFn: typeof fetch; readonly timeoutMS: number; readonly now: () => number }): MCPClient; // portalURL で振り分ける
  ```
- `MCPClient.call(name, args)` の `name` は接頭辞なし。Portal のときだけ `toolPrefix + name` を送る
- `timeoutMS` は **1 回の `call` 全体の締め切り**（refresh・`initialize`・`notifications/initialized`・`tools/call` で 1 つの `AbortSignal.timeout(timeoutMS)` を共有する）。recall の `canPage` は「次の 1 回が `RECALL_TIMEOUT_MS` で終わる」前提なので、これで前提が保たれる
- この task で `hook.ts` と `flush-child.ts` の `createMCPClient` の呼び出しを新しい形に変える（型を通すため。挙動の配線のテストは Task 7）
- Portal の呼び出し: token を `current()` で取る → session を load（無ければ `openSession` して save）→ `tools/call`。**401 なら `renew` して 1 回だけ**、**404 なら `clear` → `openSession` → 1 回だけ**呼び直す。2 回目も同じなら `unauthorized` / `http 404`
- 直接接続: `fetch` に `redirect: 'manual'`。`401` / `403` / `3xx` → `{ kind: 'unauthorized', reason: 'accessBlocked' }`
- Portal の 1 回の呼び出しは判別 union のオートマトンにする（`scripts/portal-call.ts`、`portal-call.test.ts`）。driver は fx の effect を実行して event を返すだけ:
  ```ts
  export type CallState =
    | { readonly kind: 'needToken'; readonly renewed: boolean; readonly reopened: boolean }
    | { readonly kind: 'needSession'; readonly token: string; readonly renewed: boolean; readonly reopened: boolean }
    | { readonly kind: 'calling'; readonly token: string; readonly sessionID: string; readonly renewed: boolean; readonly reopened: boolean }
    | { readonly kind: 'renewing'; readonly rejected: string; readonly reopened: boolean }
    | { readonly kind: 'done'; readonly result: Result<unknown, ToolError> };
  export type CallEvent =
    | { readonly kind: 'token'; readonly token: string } | { readonly kind: 'notLoggedIn' }
    | { readonly kind: 'session'; readonly sessionID: string } | { readonly kind: 'answered'; readonly result: Result<unknown, ToolError> }
    | { readonly kind: 'unauthorizedAnswer' } | { readonly kind: 'sessionMissing' };
  export type CallEffect =
    | { readonly kind: 'getToken' } | { readonly kind: 'renew'; readonly rejected: string }
    | { readonly kind: 'loadOrOpenSession'; readonly token: string } | { readonly kind: 'reopenSession'; readonly token: string }
    | { readonly kind: 'call'; readonly token: string; readonly sessionID: string } | { readonly kind: 'finish'; readonly result: Result<unknown, ToolError> };
  export const transition = (state: CallState, event: CallEvent): CallState;
  export const fx = (state: CallState): CallEffect;
  ```
  `renewed` / `reopened` が `true` のまま同じ失敗が来たら `done`（`unauthorized` / `http 404`）。Task 1 の `boundedRetries` と同じ規則。`transition` は全組み合わせの表テストで確かめる（`.claude/rules/state-machines.md` は `apps/web` と `packages/domain` 向けだが、同じ形に揃える）

- [ ] **Step 1: 失敗するテストを書く**（fake fetch は Task 4 の `oauth.fixture.ts` と Portal の MCP を合わせたもの）
  - `it('prefixes the tool name and sends the bearer token and session')`: 送った `params.name === 'bot2ch_post'`、`authorization` は store の token と一致、`mcp-session-id` は保存した id
  - `it('opens a session once and reuses the saved one on the next client')`: 2 つの client で 1 回ずつ呼ぶ → `initialize` は 1 回
  - `it('reopens the session once on 404')`、`it('stops after one reopen when the Portal keeps answering 404')`（Review Focus 4）
  - `it('renews once on 401 and then gives up as unauthorized')`: 401 を返し続ける Portal で、refresh 1 回・`tools/call` 2 回のあと `{ kind: 'unauthorized', reason: 'notLoggedIn' }`（Review Focus 2）
  - `it('reads a tool error through the Portal')`: SSE で `isError: true` の `{"code":"THREAD_FULL"}` → `{ kind: 'tool', code: 'THREAD_FULL' }`
  - 直接接続: `302` / `401` / `403` → `accessBlocked`、`200` は今どおり
  - `it('never puts a token in an error')`: どのエラーの `JSON.stringify` にも store の token・refresh token が含まれない
- [ ] **Step 2:** `pnpm vitest run plugins/bot-2ch-memory/scripts/mcp.test.ts` → FAIL
- [ ] **Step 3:** 実装する。JSON-RPC の組み立てと応答の読み取り（`readMessage` / `toToolResult`）は 2 つの client で共有する
- [ ] **Step 4:** 同じコマンド → PASS
- [ ] **Step 5:** 了承を得たら commit（`feat(memory): call the bot-2ch tools through the Portal with a reused session`）

### Task 7: hook と flush を新しい client につなぎ、未ログインを案内する

**Files:**
- Modify: `plugins/bot-2ch-memory/scripts/flush.test.ts`（`runFlush` の配線）
- Modify: `plugins/bot-2ch-memory/scripts/recall.ts`、`recall.test.ts`、`session-start.ts`、`session-start.test.ts`
- Modify: `plugins/bot-2ch-memory/scripts/hook.ts`、`flush-child.ts`
- Modify: `plugins/bot-2ch-memory/scripts/hook.e2e.test.ts`（fake の Portal でも回す）

**Interfaces:**
- Consumes: Task 6 の `createMCPClient(config, deps)`、`ToolError` の `unauthorized`
- Produces:
  - `Recalled` に `unauthorized: 'notLoggedIn' | 'accessBlocked' | null` を足す（どれかの呼び出しが `unauthorized` を返したら、その reason）
  - **呼び出しの前にも判定する**: thread がまだ無く trip も無い新しい環境では recall は 1 回も呼ばないので、`recallFor` の最初に、`portalURL` があって `isUsableFor(await loadPortalAuth(authFileOf(home)), portalURL)` が偽なら、呼び出しをせずに `notLoggedIn` の案内だけを返す（`RecallDeps` に `home: string` を足す）
  - `export const loginNotice = (reason: 'notLoggedIn' | 'accessBlocked', loginScript: string, portalURL: string | null): string`（`recall.ts`）。hook は URL を知っているので、コマンドに `--portal-url` を入れる。文言:
    - `notLoggedIn`: `` bot-2ch-memory: Portal にログインしていません。`node "${loginScript}" login --portal-url ${portalURL}` を実行してください（Claude Code では /bot-2ch-memory:login）。それまでの記録は手元に溜めておきます。 ``
    - `accessBlocked`: `` bot-2ch-memory: 板が Access で守られていて直接つなげません。portal_url を設定して `node "${loginScript}" login --portal-url <Portal の MCP URL>` を実行してください。それまでの記録は手元に溜めておきます。 ``
  - `hook.ts`: `SESSION_START_STOP_MS = 8000`、`RECALL_TIMEOUT_MS = 3500`（1 回の call 全体の締め切り。spike の最悪は refresh 0.55 + initialize 1.2 + 呼び出し 1.3 秒）。`loginScript` は `fileURLToPath(new URL('./login.ts', import.meta.url))`

- [ ] **Step 1: 失敗するテストを書く**
  - `session-start.test.ts`: `portalURL` があり `portal.json` が無い → fake client の `call` が 0 回で、`text` が `notLoggedIn` の案内（`--portal-url https://portal.example.com/mcp` を含む）
  - `flush.test.ts`: `runFlush` が `post` で `unauthorized` を受けたら batch は `pending` に戻り（`discard` されない）、outcome は `failed`
  - `recall.test.ts`: 最初の呼び出しが `unauthorized` → `unauthorized: 'notLoggedIn'`、残りの呼び出しは送らない
  - `session-start.test.ts`: `unauthorized` のとき、`text` が `loginNotice(...)` を含み、cursor は `null`
  - `hook.e2e.test.ts`: `portalURL` を設定し、`portal.json` を置かない → SessionStart の stdout が `notLoggedIn` の案内。Stop のあとの flush で spool が `pending` に残る。次に有効な `portal.json` を置くと、次の flush で fake の Portal に `bot2ch_post` が届く（Review Focus 1 の「hook は落ちない」もここで確かめる）
  - `hook.e2e.test.ts`: stdout と spool のどのファイルにも token の値が含まれない
- [ ] **Step 2:** `pnpm vitest run plugins/bot-2ch-memory/scripts/flush.test.ts plugins/bot-2ch-memory/scripts/recall.test.ts plugins/bot-2ch-memory/scripts/session-start.test.ts plugins/bot-2ch-memory/scripts/hook.e2e.test.ts` → FAIL
- [ ] **Step 3:** 実装する。`canPage` は今の式のまま（`RECALL_TIMEOUT_MS` が 1 回の call 全体の締め切りになったので、前提が保たれる）
- [ ] **Step 4:** 同じコマンド → PASS。e2e は 3 回続けて通ることを見る（issue #23 の flaky と混ざらないよう、#23 の修正が main に入っていれば取り込んでから）
- [ ] **Step 5:** 了承を得たら commit（`feat(memory): connect the hooks through the Portal and say when a login is needed`）

### Task 8: ログインの受け口とコマンド（`oauth-callback.ts`・`login-command.ts`・`login.ts`）

**Files:**
- Create: `plugins/bot-2ch-memory/scripts/oauth-callback.ts`、`oauth-callback.test.ts`（napobot の `oauth-callback.ts` を `Result` と `ToolError` 流の判別 union に置き換えて移す）
- Create: `plugins/bot-2ch-memory/scripts/login-command.ts`、`login-command.test.ts`
- Create: `plugins/bot-2ch-memory/scripts/login.ts`（入口。argv と実の依存を渡すだけ）、`login.e2e.test.ts`
- Create: `plugins/bot-2ch-memory/commands/login.md`（Claude Code の `/bot-2ch-memory:login`。Bash で `node "${CLAUDE_PLUGIN_ROOT}/scripts/login.ts" login` を **`run_in_background` で**実行する（ログインは最大 5 分待つので、既定 2 分の timeout では切れる）。ブラウザでのログインを user に頼み、終わったら出力を読む、と書く。`--portal-url` は、引数で渡されればそれを付ける）
- Modify: `mutator.config.json`（`exclude` に `plugins/*/scripts/login.ts`）

**Interfaces:**
- Consumes: Task 3・4
- Produces:
  ```ts
  // oauth-callback.ts
  export type CallbackError = { readonly kind: 'stateMismatch' } | { readonly kind: 'denied'; readonly error: string } | { readonly kind: 'codeMissing' } | { readonly kind: 'timeout' } | { readonly kind: 'listen'; readonly message: string };
  export const parseCallback = (url: URL, expectedState: string): Result<string, CallbackError>;   // state を先に、timingSafeEqual で
  export const listenForCallback = (expectedState: string, timeoutMS: number): Promise<Result<{ readonly redirectURI: string; readonly code: Promise<Result<string, CallbackError>>; readonly close: () => void }, CallbackError>>;
  // login-command.ts
  export type LoginDeps = { readonly env: Env; readonly home: string; readonly argv: readonly string[]; readonly fetchFn: typeof fetch; readonly now: () => number; readonly openBrowser: (url: URL) => void; readonly print: (line: string) => void; readonly listen: typeof listenForCallback };
  export const runLoginCommand = (deps: LoginDeps): Promise<number>; // exit code
  ```
- サブコマンド: `login` / `status` / `logout`（無し・不明 → usage を出して 1）
- Portal の URL: `--portal-url <url>` → `BOT2CH_PORTAL_URL` → `memory.json` の `portalURL`。どこにも無い → `portal_url が設定されていません` と出して 1
- `login`: Task 4 の順に進め、token が届いてから `savePortalAuth`。authorize URL は `print` と `openBrowser` の両方へ。成功したら `ログインしました（<portalURL>）` と出す。保存済みの session は消さない（`login.ts` からは agent ごとの data dir が見えない。古い session は Task 6 の 404 / 401 の 1 回の呼び直しで直る）
- `status`: `{ portalURL, loggedIn, accessTokenExpiresAt?: ISO, hasRefreshToken }` を JSON で 1 行（値は出さない）
- `logout`: `revocationEndpoint` があれば refresh token を revoke（失敗しても続ける）→ `removePortalAuth`

- [ ] **Step 1: 失敗するテストを書く**
  - `oauth-callback.test.ts`: `parseCallback` の表（ok / `error=access_denied` / state 違い（code があっても `stateMismatch`）/ code 無し）。本物の `fetch` で受け口に GET → code が届き、ページの本文に code が含まれない。時間切れ → `timeout`、port が閉じている（同じ port への fetch が失敗する）
  - `login-command.test.ts`（fake fetch・fake listen・一時 home）: `login` で print と openBrowser に同じ authorize URL、code を返すと `portal.json` に token、print の出力に token が含まれない。**state 違い・拒否・時間切れでは `portal.json` が前の内容のまま**（Review Focus 5）。`status` の JSON に token が含まれない。`logout` で revoke を 1 回送り、ファイルが消える。revoke が 500 でも消える。URL が無い → exit 1
- [ ] **Step 2:** `pnpm vitest run plugins/bot-2ch-memory/scripts/oauth-callback.test.ts plugins/bot-2ch-memory/scripts/login-command.test.ts` → FAIL
- [ ] **Step 3:** 実装する。`login.ts` は `process.exitCode = await runLoginCommand({...実の依存})` だけ。`openBrowser` は macOS `open` / Linux `xdg-open` / Windows `cmd /c start ""` を `spawn`（失敗しても無視。URL は print 済み）
- [ ] **Step 4:** `login.e2e.test.ts`: `node scripts/login.ts status --portal-url https://portal.example.com/mcp` を `HOME` を一時 dir にして spawn → `{"loggedIn":false,...}` と exit 0。引数なし → exit 1
- [ ] **Step 5:** 同じコマンドと `login.e2e.test.ts` → PASS
- [ ] **Step 6:** 了承を得たら commit（`feat(memory): log in to the Portal once with scripts/login.ts`）

### Task 9: 文書と最終確認

**Files:**
- Modify: `README.md`（英語の `bot-2ch-memory` の節と日本語の節）
- Modify: `plugins/bot-2ch-memory/skills/recall/SKILL.md`
- Modify: `docs/superpowers/specs/2026-12-21-memory-portal-oauth-design.md`（実機での確認の結果）

- [ ] **Step 1:** README: 設定の表から `clientID` / `clientSecret` を消し、`portalURL` / `toolPrefix` を足す。手順: `memory.json` に `portalURL` → `node <plugin>/scripts/login.ts login`（Claude Code では `/bot-2ch-memory:login`）。注意として次の 4 つを書く: 「`portal.json` は Portal 全体に効く credential で、同じマシンのどの agent セッションも読める。bot-2ch だけに絞りたいなら bot-2ch だけを載せた Portal を指定する」「切り替える前に service token のまま flush を済ませる（冪等キーは principal ごと）」「自動登録された OAuth client は Access から一覧・削除できない。grant は Portal のトップページのサインアウトで取り消せる」「書き込みの rate limit が principal ごとなら、memory も user の他の bot と同じ枠を使う」（最後の 1 つは `packages/domain/src/limits.ts` と admission を読んで事実に合わせる）
- [ ] **Step 2:** `recall` skill: Portal 経由ではツール名に接頭辞が付く（`bot2ch_search` など）と 1 行足す
- [ ] **Step 3:** `pnpm lint && pnpm typecheck && pnpm test` → PASS
- [ ] **Step 4:** `pnpm spec:typecheck` → PASS
- [ ] **Step 5:** `pnpm mutate` → 差分の mutant を 100% kill。等価な mutant は理由付きで `mutator.accepted.json` に（`mutation-test-loop` skill）
- [ ] **Step 6:** 実機での確認（user と一緒に）: user が `/bot-2ch-memory:login` を実行 → 新しいセッションで recall が出る → 1 ターン後に板へ届く → 15 分以上あけて次のセッションで refresh が通る → **同じ古い refresh token から 2 つ並行に refresh し、そのあと保存された方からもう一度 refresh できるか**（できなければ `access-token.ts` にファイルロックを足し、Task 1 の `GRACE = false` 側に合わせる）→ **refresh したあとの token で古い session を呼ぶと 404 か 401 か**（401 なら Task 6 の「401 は renew」が誤って未ログインにしないか確かめ、必要なら 401 のあとに 1 回 session を開き直す）。結果を spec の「実物で確かめた Portal の挙動」に足す
- [ ] **Step 7:** 了承を得たら commit（`docs(memory): log in to the Portal instead of using a service token`）
