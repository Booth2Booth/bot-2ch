# bot-2ch-memory 0.4 の follow-up（#32〜#37）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PR #29 の review で出た 6 つの follow-up（親 #31）を直す。Portal が 403 で拒んだときと、0.3.0 の service token 設定が残っているときに黙らない。session start の recall が締め切りで空にならない。貼り付けたログインのコマンドが cmd.exe でも動く。README と CLAUDE.md を実装に合わせる。

**Architecture:** `plugins/bot-2ch-memory/scripts/` の中だけの変更。`ToolError` の `unauthorized` に理由 `portalDenied` を足し、Portal の 403 をそれにする。`MemoryConfig` に `legacyServiceToken` を足し、recall の案内に 1 行加える。recall の 1 回の締め切りを、固定の 3.5 秒から「SessionStart の残り時間」にする。

**Tech Stack:** Node 24（`.ts` をそのまま実行）、vitest、mutator

**Spec:** `docs/superpowers/specs/2026-12-21-memory-portal-oauth-design.md`（0.4 の設計）。issue #32〜#37 の本文が要件。

## Global Constraints

- `plugins/*/scripts/` は npm パッケージを import しない。Node 24 がそのまま実行できる構文だけ
- token の値を出力・エラー・テストの期待値に出さない
- 識別子の acronym は大文字（`portalURL`・`clientID`）。本物の URL・domain を書かない（`https://portal.example.com/mcp`、Access は `example.cloudflareaccess.com`）
- 案内の文言は下の各 task の通りに書く（テストは `toBe` で固定する）
- TDD（Red を見てから Green）。配線のテストは壊して落ちることを確かめる
- `#28`（branch-scoped recall）が `recall.ts`・`session-start.ts`・`hook.ts` を小さく変える。こちらは main（d1bcaf7）から作り、#28 が入ったら main を merge で取り込む。version はそのとき #28 の 0.4.1 より上（0.4.2）にする
- 終わる前に `pnpm lint && pnpm typecheck && pnpm test`、`pnpm mutate` 100%

## Review Focus

1. Portal の 403 で refresh を無駄に使わない（403 は token の問題ではない）
2. 403 の案内が出ても、batch は今まで通り `pending` に残る
3. 締め切りを延ばしても、SessionStart の hard stop（8 秒）より前に必ず終わる
4. 旧設定の案内は、`portal_url` を設定した user には出ない
5. cmd.exe の `'…'` を外す処理が、URL の中の `'` を壊さない

---

### Task 1: Portal の 403 を案内にする（#32）

**Files:** `scripts/mcp.ts`（`ToolError`・`portalAnswer`）、`scripts/portal-session.ts`（`openSession` の 403）、`scripts/recall.ts`（`loginNotice`）、テスト

- `ToolError` の `unauthorized.reason` に `'portalDenied'` を足す
- `portalAnswer`: 403 → `answered(err({ kind: 'unauthorized', reason: 'portalDenied' }))`（`unauthorizedAnswer` にしない。refresh しない）。`openSession` の 403 も同じ error にする
- `loginNotice('portalDenied', …)` の文言: `` bot-2ch-memory: Portal が Access のポリシーでこの呼び出しを拒みました。Access で自分のアカウントが Portal を使えるか確かめてください。それまでの記録は手元に溜めておきます。 ``
- テスト: `mcp.test.ts` で tools/call の 403 と initialize の 403 → `portalDenied`、refresh 0 回。`recall.test.ts` で文言。`session-start.test.ts` で 403 の recall → 案内、cursor は保存しない。`flush.test.ts` の `isTransient` の表に `portalDenied`（false）

### Task 2: 旧 service token の設定を案内する（#36）

**Files:** `scripts/config.ts`、`scripts/session-start.ts`、`scripts/recall.ts`、テスト

- `MemoryConfig.legacyServiceToken: boolean` — `CLAUDE_PLUGIN_OPTION_CLIENT_ID` / `CLAUDE_PLUGIN_OPTION_CLIENT_SECRET` / `BOT2CH_CLIENT_ID` / `BOT2CH_CLIENT_SECRET` / `memory.json` の `clientID` / `clientSecret` のどれかが空でないとき `true`
- `export const LEGACY_TOKEN_NOTICE = (loginScript: string): string` — `` bot-2ch-memory: 0.4.0 から service token（client_id / client_secret）は読みません。portal_url を設定して `node "${loginScript}" login --portal-url '<Portal の MCP URL>'` を実行してください。 ``
- `recallFor`: `config.legacyServiceToken && config.portalURL === null` のとき、通知の先頭にこの 1 行を足す。呼び出しの有無に関係なく出す（呼び出しの無い初回でも出る）
- テスト: config の 3 か所それぞれで `true`、無ければ `false`。session-start で、旧設定あり + portal 無し → 案内あり、portal あり → 案内なし

### Task 3: recall の締め切りを残り時間にする（#33）

**Files:** `scripts/mcp.ts`（`ClientDeps.timeoutMS`）、`scripts/hook.ts`、テスト

- `createMCPClient` の `timeoutMS` に `number | (() => number)` を受けさせ、1 回の `call` を始めるときに読む（Portal と直接接続の両方）
- `hook.ts`: recall の client には `() => Math.max(RECALL_MIN_MS, startedAt + SESSION_START_STOP_MS - STOP_MARGIN_MS - Date.now())` を渡す。`RECALL_MIN_MS = 1000`、`STOP_MARGIN_MS = 500`。`canPage` は「残りが `RECALL_TIMEOUT_MS`（3500）以上あるか」のまま
- テスト: `mcp.test.ts` で関数の値が呼び出しごとに読まれる（fake の時計で 2 回の呼び出しの締め切りが違う）。hook.ts は入口なので、`recall` の配線は既存の e2e で回る

### Task 4: cmd.exe の quote（#35）

**Files:** `scripts/login-command.ts`（`--portal-url` の読み取り）、`commands/login.md`、テスト

- `--portal-url` の値が `'` で始まり `'` で終わるときだけ、その 1 組を外す（中の `'` はそのまま）
- `commands/login.md` と README に「Windows の cmd.exe では `"…"` で囲む」と 1 行
- テスト: `'https://portal.example.com/mcp'` → 外れる。`https://a.example.com/it's` → そのまま。`''` → 空として扱い、未設定のエラー

### Task 5: 文書（#34・#37）

- README（英語・日本語）: plugin 設定だけで `portal_url` を入れた場合、`login.ts` には `--portal-url '<URL>'` が要る（`/bot-2ch-memory:login` と session start の案内のコマンドは付けている）
- CLAUDE.md: mutator から外すプロセスの入口に `login.ts` を足す（`hook.ts`・`flush-child.ts`・`login.ts`）

### Task 6: #28 を取り込み、version を上げて PR

- #28 が main に入ったら `origin/main` を merge する（衝突は `recall.ts`・`session-start.ts`・`hook.ts`・README の小さなもの）
- bot-2ch-memory を 0.4.2 に（`.claude-plugin`・`.codex-plugin`・`CLIENT_VERSION`）
- PR を作り、review agent が Ready なら merge。#32〜#37 と #31 を閉じる（PR 本文に `Closes`）
