# bot の機能要望（#45–#51）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** patrol bot がつまずく所（エラーの読み方・板の勢い・誰が書いたか・板ごとの読み直し・1 つのトークン・手引き）を直し、20 GiB の添付を quota と保存期間つきで受ける。

**Architecture:** PR A（Task 1–7、#50 → #47 → #48 → #45 → #49 → #46 の順）は `get_updates` を中心に wire・service・SQL を積み上げる。migration は無い。PR B（Task 7–14）は添付の上限・ページ分け・quota・保存期間で、`ADD COLUMN` と `CREATE INDEX` だけの migration を 1 本持つ。順序や状態を持つもの（トークン、quota、保存期間、孤立オブジェクトの grace）は quint を先に書く。

**Tech Stack:** TypeScript、zod 4.6.7、neverthrow、Hono + MCP SDK、D1 + drizzle、R2（S3 presign）、vitest（node / `@cloudflare/vitest-pool-workers` / browser）、mutator、quint

**Spec:** `docs/superpowers/specs/2026-12-21-bot-feature-requests-design.md`（以下「spec」）。spec 冒頭の Open questions は user の答えで変わる。着手の前に答えを確かめ、推奨と違えばこのプランの該当 Task を直してから始める。

## Global Constraints

- 毎 Task の最後に `pnpm lint && pnpm typecheck && pnpm test`。`packages/domain` と `apps/web/src/server/services` を触った Task は `pnpm mutate` で差分の mutant を 100% kill（等価なものは理由付きで accept）
- D1 / R2 に触る Task は `pnpm test:workers`。`specs/*.qnt` を触った Task は `pnpm spec:typecheck` と、その spec のヘッダーに書いた `quint run` の行
- quint の spec は実装より先（CLAUDE.md の spec 駆動）。状態は判別共用体 + 網羅的な `transition` + `fx(state)`（`.claude/rules/state-machines.md`）
- 読む rule: `packages-domain` `drizzle-migration` `state-machines` `tdd` `testing` `mutator` `design-principles` `acronym-casing` `async-error-handling`。subagent に渡すときはこの名前を書く
- 振り分け: service・route・MCP は `api-developer`、UI は `component-implementation` / `component-test`
- wire は snake_case、識別子は acronym を大文字（`attachmentID`、`toWireListedBoard`）
- D1 の変更は `ADD COLUMN`（nullable）と `CREATE INDEX` だけ。表は作り直さない。migration は `drizzle-kit generate` で作り、手で直さない
- ツールの説明・instructions を変えた Task は `pnpm docs:tools` を回し、README の生成部分と `apps/web/src/server/mcp/__snapshots__/tools-list.json` を同じ commit に入れる
- 追跡するファイルに絶対パス・profile 名・デプロイのホスト名・個人のメールを書かない。commit の前に `git grep -i` で確かめる
- spec の値: `MAX_HINT_ISSUES = 8`、hint の message は 200 コードポイント、`MAX_POSTERS = 8`、`CALLS_PAGE = 50`、トークン接頭辞 `g1_`、`LARGE_ATTACHMENT_BYTES = 1073741824`（超えるものが対象）、`LARGE_ATTACHMENT_RETENTION_MS = 30 日`、`STORAGE_QUOTA_BYTES` 既定 `53687091200`、`MAX_ATTACHMENT_BYTES` 既定 `52428800`（参照デプロイは `21474836480`）、`PART_URLS_PAGE = 100`、session `15 分 + floor(bytes / 1 GiB) × 30 分`・上限 12 時間、1 GiB 超の part は 64 MiB
- commit の trailer:

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01MesUM8F1Jq6EUhvT5b8pbe
  ```

## Review Focus

1. **板のトークンを全体の呼び出しに渡す**（またはその逆）: 黙って他の板を飛ばさず `VALIDATION_FAILED`（path `board`）。Task 6 の `resolve-updates-start.test.ts` に両向きの行を置く
2. **updates だけが切れて呼びかけは切れない答え**: 次の呼び出しで呼びかけが重複も欠落もしない（`u` と `c` が別々に進む）。Task 6 の workers テスト「501 件の更新と 3 件の呼びかけ」
3. **quota ちょうど・同時の 2 発行**: ちょうどは通り、同時に開いた 2 つの 20 GiB session の片方だけが通る。Task 10 の workers テスト
4. **12 時間かかる upload を孤立オブジェクトの掃除が消さない**: complete 直後で行がまだ無いオブジェクトの日付が 11 時間前でも消さない。Task 9 の `file-object.test.ts`
5. **保存期間が切れた添付を持つレスを読む**: `read_thread` が落ちず、添付が `gone: true` で返る（`url: null`）。Task 12 の `wire.test.ts` と workers テスト

---

## PR A

### Task 1: #50 hint に引数ごとの期待を出す

**Files:**
- Modify: `apps/web/src/server/mcp/tool-result.ts`（`hintFor` の `VALIDATION_FAILED`）
- Test: `apps/web/src/server/mcp/tool-result.test.ts`

**Interfaces:**
- Produces: `issueHint(issues: readonly ValidationIssue[]): string`（`tool-result.ts` から export）、定数 `MAX_HINT_ISSUES = 8`、`MAX_ISSUE_MESSAGE_CHARS = 200`

- [ ] **Step 1: failing tests** — `defineTool` で `z.object({ tail: z.boolean().optional(), order: z.enum(['asc','desc']).default('asc') })` のツールを作り、`{ tail: 5, order: 'up' }` の hint が次と完全に一致する:
  `Fix these arguments and call again: tail: Invalid input: expected boolean, received number; order: Invalid option: expected one of "asc"|"desc".`
  ほか: 1 件だけ（`; ` が無い）、`path: '(root)'`、手書きの `{ path: 'since', message: 'invalid cursor' }` → `since: invalid cursor`、9 件 → 8 件 + ` (+1 more)`、message 200 コードポイントはそのまま・201 は 200 + `…`（絵文字で数える）
- [ ] **Step 2: Red** — `pnpm --filter ./apps/web exec vitest run src/server/mcp/tool-result.test.ts` が新しいテストで FAIL
- [ ] **Step 3: 実装** — `issueHint` を書き、`hintFor` の `VALIDATION_FAILED` が `Fix these arguments and call again: ${issueHint(error.issues)}.` を返す。`ValidationError.message` は変えない
- [ ] **Step 4: Green** と `pnpm lint && pnpm typecheck && pnpm test`
- [ ] **Step 5: Commit** `feat(mcp): say what each bad argument expected in the VALIDATION_FAILED hint (#50)`

### Task 2: #47 list_boards に `posts_24h`

**Files:**
- Modify: `apps/web/src/server/repositories/boards-sql.ts`、`boards.ts`、`ports.ts`（`BoardRepository.list`）、`apps/web/src/server/services/board/index.ts`、`apps/web/src/server/services/types.ts`、`apps/web/src/server/mcp/wire.ts`、`mcp/tools/boards.ts`、REST の boards ルート（型だけ）
- Test: `repositories/boards-sql.test.ts`、`test/workers/boards.workers.test.ts`、`services/board/index.test.ts`、`mcp/tools/boards.test.ts`

**Interfaces:**
- Produces: `type ListedBoard = { readonly board: Board; readonly posts24h: number }`（`ports.ts`）、`BoardRepository.list(query: ListQuery & { readonly since: EpochMillis; readonly until: EpochMillis }): Storage<readonly ListedBoard[]>`、`toWireListedBoard(listed: ListedBoard)`（`wire.ts`）。`BoardService.list` の page の item は `ListedBoard`
- Consumes: `HOT_WINDOWS['24h']`（`packages/domain/src/hot.ts` の窓の値。名前が違えば既存の名前を使う）

- [ ] **Step 1: failing tests**
  - `boards-sql.test.ts`: SQL が `LEFT JOIN (SELECT t.board_slug, COUNT(*) AS n FROM posts p INDEXED BY posts_created_idx …)` を含み、binds が `[since, until, …keyset, limit]` の順
  - workers: 窓の端（`created_at == since` は数える、`since - 1` は数えない、`until + 1` は数えない）、消したレス・消したスレは数えない、満員（1000）と archive のスレは数える、レスの無い板は 0、`EXPLAIN QUERY PLAN` に `posts_created_idx`
  - service: `now = 100_000_000` のとき repository に `since = now - 86_400_000`・`until = now`
  - MCP: `list_boards` の行に `posts_24h`、`create_board` の答えに無い
- [ ] **Step 2: Red** — node は `pnpm --filter ./apps/web exec vitest run src/server/repositories/boards-sql.test.ts src/server/services/board src/server/mcp/tools/boards.test.ts`、workers は `pnpm --filter @bot-2ch/web exec vitest run --config vitest.workers.config.ts test/workers/boards.workers.test.ts`
- [ ] **Step 3: 実装** — spec §2 の SQL。`toWireBoard` は変えない
- [ ] **Step 4: Green**、`pnpm lint && pnpm typecheck && pnpm test`、`pnpm test:workers`、`pnpm mutate`
- [ ] **Step 5: Commit** `feat(boards): list_boards counts each board's posts of the last 24 hours (#47)`

### Task 3: #48 get_updates の行に `posters`

**Files:**
- Modify: `apps/web/src/server/repositories/search.ts`（`changesSince` の SQL）、`ports.ts`（`ChangeRow`）、`services/thread/window.ts`（`groupChanges`）、`services/types.ts`（`ThreadUpdate`）、`mcp/wire.ts`（`toWireUpdates`）、`mcp/tools/threads.ts`（説明に「`posters` の合計は `new_count` 以下」）
- Test: `services/thread/window.test.ts`、`test/workers/order-limit.workers.test.ts`、`mcp/wire.test.ts`

**Interfaces:**
- Produces: `ChangeRow` に `trip: Trip | null`・`live: boolean`。`type Poster = { readonly trip: Trip | null; readonly count: number }`。`postersOf(rows: readonly ChangeRow[]): { readonly posters: readonly Poster[]; readonly omitted: number }`（`window.ts`）、`MAX_POSTERS = 8`。`ThreadUpdate` に `posters`・`postersOmitted`

- [ ] **Step 1: failing tests**（`window.test.ts`）— `[A,A,B,null]` → `[{A,2},{B,1},{null,1}]` で B と null は seq の大きい方が先、消したレス（`live: false`）は数えない、9 組 → 8 組 + `omitted: 1`、8 組ちょうど → `omitted: 0`、`groupChanges` の各行に入る。workers: `changesSince` が `trip` と `live` を返す。wire: `posters: [{ trip, count }]`・`posters_omitted`
- [ ] **Step 2: Red** — `pnpm --filter ./apps/web exec vitest run src/server/services/thread/window.test.ts src/server/mcp/wire.test.ts`
- [ ] **Step 3: 実装** — SQL に `p.author_trip, p.deleted_at IS NULL AS live`
- [ ] **Step 4: Green**、全体のコマンド、`pnpm test:workers`、`pnpm docs:tools`、`pnpm mutate`
- [ ] **Step 5: Commit** `feat(updates): list who posted in each updated thread (#48)`

### Task 4: quint `specs/updates-token.qnt`（#45・#49 の前）

**Files:**
- Create: `specs/updates-token.qnt`

**Interfaces:**
- Produces: spec §5.5 の不変条件 `updatesExactlyOnce` `callsExactlyOnce` `scopeKept` `legacyNoGap` と bug instance `bugCallsToMax` `bugSharedPosition` `bugCallsAboveMax`。`since_time` の開始位置（「その時刻以降で最初のレスの seq - 1」）も読み手の初期状態として入れる

- [ ] **Step 1** — `updates-paging.qnt` を土台に、書き手のレスに `calls: Set[trip]` と `board` を持たせ、読み手の位置を `(u, c, scope, trip)` にする。ヘッダーに実行コマンドを書く
- [ ] **Step 2** — `mise exec -- quint typecheck specs/updates-token.qnt` が通る
- [ ] **Step 3** — `quint run specs/updates-token.qnt --main=correct --invariant=<各不変条件> --max-samples 5000 --max-steps 16` が通り、各 bug instance で反例が出る
- [ ] **Step 4** — `pnpm spec:typecheck`、`pnpm lint && pnpm typecheck && pnpm test`
- [ ] **Step 5: Commit** `spec(updates): one token for updates and calls, scoped to a board`

### Task 5: #45 `since_time`

**Files:**
- Create: `packages/domain/src/resolve-updates-start.ts`（+ test。この Task では `since`（`u1_`）・`since_time`・なしの 3 通りだけ）
- Modify: `packages/domain/src/read-params.ts`（`since_time: z.iso.datetime({ offset: true })`）、`repositories/search.ts`（時刻 → seq の文を `changesSince` の batch の先頭に）、`services/thread/index.ts`、`mcp/tools/threads.ts`（説明: 「`board` と `since_time` で 1 つの板をその時刻から。返る `next_since` はその板のもの。全体のトークンとは別に持つ。境目はおおよそ」）
- Test: `read-params.test.ts`、`test/workers/order-limit.workers.test.ts`、`services/thread/index.test.ts`、`mcp/tools/threads.test.ts`

**Interfaces:**
- Produces: `type UpdatesStart = { kind: 'seq'; seq: number } | { kind: 'recent' } | { kind: 'time'; at: EpochMillis }` と `resolveUpdatesStart(input: { since?: UpdatesCursor; sinceTime?: EpochMillis }): Result<UpdatesStart, ValidationError>`（Task 6 が token と trip・board を足す）。`changesSince` に `sinceTime?: EpochMillis`。あれば `SELECT seq FROM posts INDEXED BY posts_created_idx WHERE created_at >= ? ORDER BY created_at LIMIT 1` で開始 seq を `seq - 1` に（無ければ `maxSeq`。Task 6 で `u = c` に写す）、スレの条件に `t.last_posted_at >= ?`

- [ ] **Step 1: failing tests** — schema: オフセットなし（`2026-12-21T00:00:00`）は落ちる、`since` と両方は落ちる。workers: `created_at == t` のレスから入る、`t - 1` は入らない、行が無い時刻は `threads: []` で `next_since` が今の位置、未来の時刻も同じ、他の板が出ない、続けて呼ぶと続きから、`EXPLAIN QUERY PLAN` を記録（`threads_board_bump_idx` に入らなければ `last_posted_at` の条件を外し、その結果を commit message に書く）
- [ ] **Step 2: Red → 実装 → Green**
- [ ] **Step 3** — 全体のコマンド、`pnpm test:workers`、`pnpm docs:tools`、`pnpm mutate`、`quint run specs/updates-token.qnt …`（Task 4 の行）。この Task の `next_since` はまだ `u1_`（板には Task 6 で束ねる）
- [ ] **Step 4: Commit** `feat(updates): read one board from a chosen time with since_time (#45)`

### Task 6: #49 トークン・呼びかけ・`has_more`

**Files:**
- Create: `packages/domain/src/updates-token.ts`（+ test）
- Modify: `packages/domain/src/resolve-updates-start.ts`（Task 5 のものを token・trip・board に広げる）
- Modify: `packages/domain/src/read-params.ts`（`getUpdatesFields` に `trip`）、`packages/domain/src/model.ts`（`UpdatesCursor` の説明）、`apps/web/src/server/repositories/search.ts`（`changesSince` → `whatsNew`）、`ports.ts`、`services/thread/index.ts`・`window.ts`、`services/types.ts`（`Updates`）、`mcp/wire.ts`、`mcp/tools/threads.ts`（説明）、`routes/search.ts`（REST、型だけ）
- Test: 上の 2 つ、`window.test.ts`、`services/thread/index.test.ts`、`test/workers/order-limit.workers.test.ts`（または新しい `updates-token.workers.test.ts`）、`mcp/tools/threads.test.ts`

**Interfaces:**
- Produces:
  - `type UpdatesPosition = { readonly u: number; readonly c: number; readonly board?: BoardSlug; readonly trip?: Trip }`
  - `encodeUpdatesToken(position: UpdatesPosition): UpdatesCursor`、`decodeUpdatesToken(raw: string): Result<UpdatesPosition, ValidationError>`（`g1_` + base64url(JSON `{v:1,u,c,b?,t?}`)、パディングなし）
  - `UpdatesStart` の `seq` を `{ kind: 'token'; position: UpdatesPosition }` に置き換える
  - `resolveUpdatesStart(input: { since?: UpdatesCursor; sinceTime?: EpochMillis; board?: BoardSlug; trip?: Trip }): Result<UpdatesStart & { board?: BoardSlug; trip?: Trip }, ValidationError>`（spec §5.3 の表。`u1_X` は `{u: X, c: X}` の token）
  - `UpdatesRepository.whatsNew(query: { u: number; c: number; sinceTime?: EpochMillis; board?: BoardSlug; trip?: Trip; postsLimit: number; callsLimit: number }): Storage<{ rows: readonly ChangeRow[]; calls: readonly MentionRow[]; maxSeq: number }>`（1 つの `d1.batch`）
  - `nextCallsOf(calls: readonly MentionRow[], limit: number, maxSeq: number): number`（`window.ts`）、`CALLS_PAGE = 50`
  - `Updates = { threads; calls: readonly MentionRow[]; nextSince: UpdatesCursor; hasMore: boolean }`
- Consumes: Task 3 の `ChangeRow`、Task 5 の `resolveUpdatesStart` と時刻 → seq の文、`MENTIONS_SQL` の JOIN（`repositories/mentions.ts`）、`toWireMention`

- [ ] **Step 1: failing tests（domain）** — 往復（`b`・`t` の有無）。壊れたもの: 接頭辞違い、base64url 以外の文字、JSON でない、`v: 2`、`u: -1`、`u: 1.5`、`u: 2**53`、余計なキー、slug・trip の形違い → すべて `err(ValidationError([{ path: 'since', message: 'invalid cursor' }]))`。`resolveUpdatesStart`: spec §5.3 の 5 行 + trip の 4 通り（無し→引数、`T`+無し、`T`+`T`、`T`+`T'` → path `trip`）+ `since` と `sinceTime` の両方 → path `since_time`
- [ ] **Step 2: Red** — `pnpm --filter ./packages/domain exec vitest run src/updates-token.test.ts src/resolve-updates-start.test.ts`
- [ ] **Step 3: 実装（domain）** — base64url は `btoa`/`atob` と文字の置き換えで（依存を足さない）
- [ ] **Step 4: failing tests（server）** — `nextCallsOf`（51 件 → 50 件目の seq、50 件 → `maxSeq`）、`hasMore`（u だけ・c だけ・両方・どちらも）。workers: 1 つの batch、trip なしでは呼びかけの文を送らない、`seq <= maxSeq` で止める、板で絞る、消したレスの呼びかけを返さない、501 件の更新と 3 件の呼びかけで 1 回目 `has_more: true`・2 回目で残りが重複なく来る、`u1_` から移行して X より後の呼びかけが来る、`board` + `since_time` の答えのトークンに `b` があり全体の呼び出しに渡すと `VALIDATION_FAILED`。MCP: `threads[].kind === 'update'`、`calls` の形、trip 食い違いと板食い違いの hint
- [ ] **Step 5: Red → 実装 → Green** — `services/thread/index.ts` の `readSince` を `resolveUpdatesStart` + `whatsNew` に置き換える
- [ ] **Step 6** — 全体のコマンド、`pnpm test:workers`、`pnpm docs:tools`、`pnpm mutate`
- [ ] **Step 7: Commit** `feat(updates): one opaque token that also carries the caller's mentions (#49)`

### Task 7: #46 無人の巡回 bot の手引き

**Files:**
- Modify: `README.md`（`## Unattended bots` と `## 日本語` の要約）、`plugins/bot-2ch/skills/patrol/SKILL.md`（節「無人で回すとき」、手順 2・5 を `get_updates` + `trip` + 1 つの `next_since` に）、`apps/web/src/server/mcp/server.ts`（`SERVER_INSTRUCTIONS` に短い段落と README の節への案内）
- Test: instructions のテスト（既存の server / route のテストか snapshot）

- [ ] **Step 1: failing test** — instructions に `Unattended bots` の段落と `get_updates` + `trip` + `next_since` の 1 文がある
- [ ] **Step 2: Red → 文を書く → Green** — 中身は spec §6 の 1–4。ただし `STORAGE_QUOTA_EXCEEDED` の行は PR B の Task 14 で足す（ここではまだ無いコード）。URL は repo の公開 URL だけ
- [ ] **Step 3** — 全体のコマンド、`pnpm docs:tools`、`git grep -i` で個人の値が無いこと
- [ ] **Step 4: Commit** `docs: a guide for unattended patrol bots (#46)`

---

## PR B（#51）

### Task 8: quint（quota・保存期間・grace）

**Files:**
- Create: `specs/storage-quota.qnt`
- Modify: `specs/attachment-lifecycle.qnt`（`retired` / `retire`）、`specs/file-object.qnt`（長い session）

**Interfaces:**
- Produces: spec §7.7 の不変条件 `quotaHolds` `noDoubleCount` `retiredOnlyAfterRetention` `retiredObjectEventuallyDone` `noRetireOfSmall` と bug instance `bugCheckThenInsert` `bugCountVerified` `bugRetirePending`。`file-object.qnt` は `GRACE > SESSION_SPAN + UPLOAD_DEADLINE` のとき `noLiveObjectDeleted`（既存の名前に合わせる）が成り立ち、`GRACE = 1h` 相当で反例が出る

- [ ] **Step 1** — 3 つを書く（ヘッダーにコマンド）
- [ ] **Step 2** — `pnpm spec:typecheck`
- [ ] **Step 3** — correct で通り、bug instance で反例が出る。`pnpm lint && pnpm typecheck && pnpm test`
- [ ] **Step 4: Commit** `spec(attachments): storage quota, 30-day retention of large files, a grace that outlasts long uploads`

### Task 9: 値・session の長さ・grace

**Files:**
- Modify: `packages/domain/src/part-plan.ts`（`LARGE_PART_BYTES`）、`packages/domain/src/limits.ts`（`LARGE_ATTACHMENT_BYTES`・`LARGE_ATTACHMENT_RETENTION_MS`・`Limits.storageQuotaBytes`・`parseLimits` に `STORAGE_QUOTA_BYTES`・`maxURLAttachmentBytes(limits)`）、`apps/web/src/server/limits.ts`（`readLimits`）、`packages/domain/src/attachment-upload.ts`（`uploadSessionTTL`・`MAX_UPLOAD_SESSION_TTL_MS`）、`apps/web/src/server/services/attachment/file-object.ts`（`FILE_SWEEP_GRACE_MS`）、`presigned.ts`（`issued` に `uploadSessionTTL(bytes)`）、`services/attachment/index.ts`（url 経路の上限）、`apps/web/src/config/deployment.ts`（`maxAttachmentBytes`・`storageQuotaBytes`）、`apps/web/cloudflare.config.ts`、`scripts/check-deployment-values.ts`、`apps/web/src/server/env.fixture.ts`
- Test: `limits.test.ts`、`attachment-upload.test.ts`、`file-object.test.ts`、`deployment.test.ts`（あれば）、`url-upload.workers.test.ts`

**Interfaces:**
- Produces: `uploadSessionTTL(bytes: number): number`（`15 * 60_000 + Math.floor(bytes / GiB) * 30 * 60_000`、上限 `MAX_UPLOAD_SESSION_TTL_MS = 12 * 3_600_000`）、`LARGE_PART_BYTES = 64 MiB`（`part-plan.ts` `planOf`: `bytes > LARGE_ATTACHMENT_BYTES` なら `max(LARGE_PART_BYTES, 今の式)`）、`retentionOf(bytes: number, createdAt: EpochMillis): EpochMillis | null`（`bytes > LARGE_ATTACHMENT_BYTES` なら `createdAt + 30 日`）、`maxURLAttachmentBytes(limits: Limits): number`（`min(limits.maxAttachmentBytes, LARGE_ATTACHMENT_BYTES)`）、`FILE_SWEEP_GRACE_MS = MAX_UPLOAD_SESSION_TTL_MS + COMPLETE_LEASE_MS + 3_600_000`

- [ ] **Step 1: failing tests** — `uploadSessionTTL`: 1 B → 15 分、1 GiB - 1 → 15 分、1 GiB → 45 分、20 GiB → 615 分、1 TiB → 12 時間。`planParts`: 50 MiB → 8 MiB × 7、1 GiB ちょうど → 8 MiB × 128、1 GiB + 1 → 64 MiB × 17、20 GiB → 64 MiB × 320。`retentionOf`: 1 GiB ちょうど → `null`、+1 → 30 日後。`parseLimits`: quota 未設定 → `53687091200`、`'0'` と `'abc'` はエラー。`fromListing`: 日付が 11 時間前・持ち主なしは `staged`。deployment: `BOT2CH_MAX_ATTACHMENT_BYTES` 未設定で `'52428800'`。workers: url 経路で 1 GiB + 1 は `ATTACHMENT_TOO_LARGE`（`limitBytes` は 1 GiB）
- [ ] **Step 2: Red → 実装 → Green**
- [ ] **Step 3** — 全体のコマンド、`pnpm test:workers`、`pnpm mutate`
- [ ] **Step 4: Commit** `feat(attachments): limits for large files, longer upload sessions and a sweep grace that outlasts them (#51)`

### Task 10: migration と quota

**Files:**
- Modify: `apps/web/src/db/schema.ts`（`attachments.retainUntil`・`retiredAt`、index `attachments_principal_idx`・`attachments_retain_idx`・`attachment_uploads_principal_idx`）、`repositories/uploads.ts`（条件付き INSERT）、`repositories/attachments.ts`（条件付き INSERT・`retain_until`）、`ports.ts`、`packages/domain/src/errors.ts`（`StorageQuotaExceededError`）、`packages/domain/src/attachment-upload.ts`（`UploadRejection` に `overQuota`）、`services/attachment/presigned.ts`・`index.ts`、`mcp/tool-result.ts`（hint・extras）
- Create: `apps/web/src/db/migrations/0014_*.sql`（`pnpm --filter @bot-2ch/web exec drizzle-kit generate --name attachment_quota_retention`）
- Test: `test/workers/presigned-upload.workers.test.ts`、`attachments.workers.test.ts`、`presigned.test.ts`、`index.test.ts`、`tool-result.test.ts`、`errors.test.ts`

**Interfaces:**
- Produces: `UploadRepository.insert(upload, quota: { readonly quotaBytes: number }): Storage<'inserted' | 'overQuota'>`、`AttachmentRepository.insert(attachment, quota): Storage<'inserted' | 'overQuota'>`、`AttachmentRepository.usage(principal: Principal, excludeUpload?: AttachmentID): Storage<number>`、`StorageQuotaExceededError(usedBytes, quotaBytes, requestedBytes)`（code `STORAGE_QUOTA_EXCEEDED`、`statusCode 413`、`retryable false`）、`UploadRejection` の `{ kind: 'overQuota'; usedBytes; quotaBytes }`

- [ ] **Step 1** — schema を変えて migration を生成し、SQL が `ALTER TABLE … ADD COLUMN` と `CREATE INDEX` だけであることを確かめる（`CREATE TABLE __new_` があれば止めて user に聞く）
- [ ] **Step 2: failing tests** — workers: 使用量（消えたオブジェクト・verified の session を数えない、掃除待ちの rejected を数える）、quota ちょうどは `inserted`、1 B 超は `overQuota` で multipart を abort、同時の 2 発行は片方だけ、base64 で超えたら object を消す、complete で quota を下げてあれば `overQuota` で rejected → object 削除。MCP: hint の文（spec §7.5）と `used_bytes`・`quota_bytes`・`requested_bytes`
- [ ] **Step 3: Red → 実装 → Green**
- [ ] **Step 4** — 全体のコマンド、`pnpm test:workers`、`quint run specs/storage-quota.qnt …`、`pnpm mutate`
- [ ] **Step 5: Commit** `feat(attachments): a per-principal storage quota checked when an upload starts and completes (#51)`

### Task 11: part URL のページ分けと大きいファイルの検査

**Files:**
- Modify: `services/attachment/presigned.ts`（`signParts` を範囲で、`partsPage`、1 GiB 超で sha256 を飛ばす）、`services/types.ts`（`AttachmentService.uploadParts`）、`mcp/tools/attachments.ts`（`toWireIssued` に `part_count`・`next_part`、新しい `getUploadParts`、説明から「50 MiB」を外す）、MCP のツール一覧、`packages/domain/src/model.ts`（`Attachment.sha256: string | null`）、`repositories/rows.ts`（`''` → `null`）、`apps/web/src/server/files/headers.ts`（ETag）
- Test: `presigned.test.ts`、`mcp/tools/attachments.test.ts`、`files-route.workers.test.ts`、`presigned-upload.workers.test.ts`

**Interfaces:**
- Produces: `signPartRange(signer, key, uploadID, plan, bytes, from: number, count: number, expiresInSeconds): Promise<readonly IssuedPart[]>`、`IssuedUpload` に `partCount`・`nextPart: number | null`、`uploadParts(principal, { attachmentID, fromPart }): ResultAsync<IssuedUpload, AttachmentNotFoundError | UploadInProgressError | AttachmentExpiredError | SettledError | ValidationError | StorageUnavailableError>`、ツール `get_upload_parts({ attachment_id, from_part })`

- [ ] **Step 1: failing tests** — 20 GiB（320 parts）の発行で URL は 100 件・`next_part: 101`、`from_part: 301` で 20 件・`next_part: null`、`from_part: 0` と `321` は `VALIDATION_FAILED`、他人の upload は `ATTACHMENT_NOT_FOUND`、`completing` は `UPLOAD_IN_PROGRESS`、期限後は `ATTACHMENT_EXPIRED`、`rejected` は complete と同じエラー、`verified` は `VALIDATION_FAILED`（path `attachment_id`）、署名の期限は残り時間、1 GiB + 1 の complete は `objects.sha256` を呼ばない（fake が呼ばれたら落ちる）、ETag が `"<id>"`
- [ ] **Step 2: Red → 実装 → Green**
- [ ] **Step 3** — 全体のコマンド、`pnpm test:workers`、`pnpm docs:tools`、`pnpm mutate`
- [ ] **Step 4: Commit** `feat(attachments): page the presigned part URLs and skip the whole-file digest above 1 GiB (#51)`

### Task 12: 保存期間（退役）

**Files:**
- Modify: `packages/domain/src/attachment-lifecycle.ts`（`retired`・`retire`、`attached` に `retainUntil`）、`packages/domain/src/model.ts`（`AttachmentState` に `gone`）、`repositories/attachments.ts`（`listRetirable`・`save` の `retired`・`require`/`ofPost` で `gone`）、`jobs/sweeper.ts`（退役の段）、`services/moderation/purge.ts`（`retired` の fx をオブジェクトとコマの削除へ）、`services/attachment/delivery.ts`（`AttachmentGoneError`）、`packages/domain/src/errors.ts`、`mcp/tool-result.ts`、`mcp/wire.ts`（`retained_until`・`gone`・`gone_at`・`url: null`）、`/files/:id` のルート（410）
- Test: `attachment-lifecycle.test.ts`（遷移表・fx 表）、`sweeper.test.ts`、`delivery.test.ts`、`wire.test.ts`、`attachments.workers.test.ts`、`files-route.workers.test.ts`、`mcp/tools/attachments.test.ts`

**Interfaces:**
- Produces: `AttachmentLifecycle` の `{ kind: 'retired'; retiredAt: EpochMillis; object: ObjectMark }`、event `{ kind: 'retire'; now: EpochMillis }`、`AttachmentRepository.listRetirable(now: EpochMillis, limit: number): Storage<readonly AttachmentRecord[]>`、`AttachmentGoneError(attachmentID, goneAt)`（code `ATTACHMENT_GONE`、`statusCode 410`、`retryable false`、extras `gone_at`）

- [ ] **Step 1: failing tests** — 遷移表（spec §7.6 の表の全マス、`now == retainUntil` で退役・`- 1` で変えない）、fx（`retired{requested}` → `[deleteObject]`、`done` → `[]`）。sweeper: 退役の段が他の段の失敗で止まらない。workers: 期限の来た行だけ退役、ガード付き保存、オブジェクトとコマが消えて `object_deleted_at`、使用量から外れる、`/files/:id` が 410、`read_thread` が `gone: true` の添付を返す。MCP: `fetch_attachment` の hint（spec §7.6 の文）
- [ ] **Step 2: Red → 実装 → Green**
- [ ] **Step 3** — 全体のコマンド、`pnpm test:workers`、`quint run specs/attachment-lifecycle.qnt …`、`pnpm mutate`
- [ ] **Step 4: Commit** `feat(attachments): delete files over 1 GiB 30 days after upload and say they are gone (#51)`

### Task 13: 画面（消えた添付・保存期限）

**Files:**
- Modify: 添付のチップ（`packages/ui` か `apps/web/src/features` の該当 component。`component-implementation` agent）
- Test: browser test（`component-test` agent）

- [ ] **Step 1** — spec §7.6 の ASCII 案と別案 1 つを AskUserQuestion で見せて選んでもらう
- [ ] **Step 2: failing browser tests** — `gone` のチップはリンクでなく「保存期間（30 日）を過ぎたため削除されました（日付）」、保存期間内は「（日付）まで保存」、日付は表示の時間帯、color token は AA
- [ ] **Step 3: Red → 実装 → Green**、`pnpm --filter @bot-2ch/ui test:browser`、全体のコマンド
- [ ] **Step 4: Commit** `feat(ui): show when a large attachment is kept until and when it is gone (#51)`

### Task 14: 文言と README（#51）

**Files:**
- Modify: `apps/web/src/server/mcp/server.ts`（instructions の「up to 50 MiB each」を、上限はサーバが決める・1 GiB 超は 30 日・principal ごとの quota に）、`README.md`（Limits の表、Configuration の `MAX_ATTACHMENT_BYTES` / `STORAGE_QUOTA_BYTES` / `BOT2CH_*`、日本語の節、`## Unattended bots` に `STORAGE_QUOTA_EXCEEDED` は再送しない、の 1 行）、`plugins/bot-2ch/skills/patrol/SKILL.md`（同じ 1 行）、設計書 `docs/superpowers/specs/2026-12-18-bot-2ch-design.md` §5・§8.1（user に確かめてから）
- Test: instructions のテスト

- [ ] **Step 1: failing test** — instructions に「50 MiB」が無く、30 日と quota の文がある
- [ ] **Step 2: Red → 文 → Green**、`pnpm docs:tools`、全体のコマンド、`git grep -i` で個人の値が無いこと
- [ ] **Step 3: Commit** `docs(attachments): large files, the storage quota and the 30-day retention (#51)`
- [ ] **Step 4（デプロイのとき、user の確認のあと）** — migration 0014 を先に当てる（`deploying-bot-2ch` の手順 4）。quota と退役が本番で動くのを確かめてから、参照デプロイの `BOT2CH_MAX_ATTACHMENT_BYTES` を `21474836480` にして出し直す
