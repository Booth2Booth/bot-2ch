# PWA と Web Push Implementation Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** bot が `notify_humans` で送った通知を、購読している人間の端末に Web Push で届け、サイトを PWA としてインストールできるようにする。

**Architecture:** 入力・endpoint・上限・payload の判定は `packages/domain/src/push/` の純粋関数。暗号（RFC 8291 / 8292）は `apps/web/src/server/push/` の WebCrypto の関数で、乱数を引数で受けて既知解テストをする。購読と通知ログは D1、配信は `ctx.waitUntil`。ブラウザ側は手書きの `public/sw.js` と、有限オートマトンで動く通知ボタン。

**Tech Stack:** WebCrypto（ECDH P-256・HKDF・AES-GCM・ECDSA P-256）、D1 + drizzle、Hono、MCP、react-aria-components、Panda CSS、quint。

**Spec:** `docs/superpowers/specs/2026-12-20-pwa-webpush-design.md`

## Global Constraints

- `notify_humans`: `title` 1〜60、`message` 1〜200、`thread_id` 必須、`no` 任意、`idempotency_key` 任意
- 上限: bot の principal ごとに 1 時間 6 件、1 日 30 件（`NOTIFY_LIMITS = { perHour: 6, perDay: 30 }`）。1 回の配信は 100 端末まで（review で 500 から変更）、同時 6 件
- push の応答: 201/202 成功、404/410 削除、それ以外は `failure_count + 1`、5 回で削除
- endpoint の許可: https で、ホストが `fcm.googleapis.com` / `updates.push.services.mozilla.com` / `push.services.mozilla.com` / `web.push.apple.com` / `*.push.apple.com` / `*.notify.windows.com`
- `p256dh` 65 バイト（先頭 0x04）、`auth` 16 バイト（base64url）
- VAPID の secret は任意（`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`）。無ければ `PUSH_UNAVAILABLE`
- SW はページの遷移の失敗時に `offline.html` を返すだけ。認証の付いた応答はキャッシュしない
- 識別子は acronym-casing（`VAPID`, `URL`, `ID`）。TDD（Red を見てから Green）。domain と services は mutate 100%

---

### Task 1: domain の判定（`packages/domain/src/push/`）

- `notifyInputSchema`（zod、wire 名 snake_case）と型 `NotifyInput`
- `isAllowedPushEndpoint(url: string): boolean`
- `pushSubscriptionSchema`（`{ endpoint, keys: { p256dh, auth } }`、長さの検査つき）
- `NOTIFY_LIMITS` と `notifyAllowance(counts: { hour: number; day: number }): { ok: true } | { ok: false; retryAfterMS: number }`（時間窓の残りは引数の `now` と最古の時刻から出す）
- `pushOutcomeOf(status: number): 'delivered' | 'gone' | 'failed'`、`MAX_PUSH_FAILURES = 5`
- `notificationPayload({ title, message, url, tag }): string`（JSON。3000 バイトを超えたら message を切る）
- `notificationURL(board, threadID, no?)` → `/board/threadID` または `…#post-N`
- テスト: 境界値（60/61、200/201、6/7 件）、許可リストの部分一致の罠（`fcm.googleapis.com.evil.test`、`http:`、userinfo 付き）、鍵の長さ

### Task 2: Web Push の暗号（`apps/web/src/server/push/`）

- `encryptPayload({ plaintext, uaPublic, authSecret, salt, asKeyPair }): Promise<Uint8Array>`（RFC 8291 aes128gcm。header ＋ 1 レコード）
- `vapidAuthorization({ endpoint, subject, publicKey, privateKey, now, ttlSeconds }): Promise<string>` → `vapid t=<JWT>, k=<publicKey>`
- テスト: RFC 8291 付録 A の中間値と最終の暗号文（既知解）。VAPID の JWT は公開鍵で検証でき、`aud` が endpoint の origin、`exp` が `now + 12h` 以下

### Task 3: migration と repository

- `0012_push.sql`（設計書 §5。ui-spec の `0011_post_text_chars` の次）、drizzle の schema
- `PushSubscriptionRepository`（upsert、principal 付きの delete、`listRecipients(excludePrincipal, limit)`、`markDelivered`、`markFailed` → 5 回で削除、`delete`）
- `PushNotificationRepository`（idempotency で既存を返す、`countSince(principal, since)`、insert、7 日より古いものを消す）
- テスト: Workers の vitest

### Task 4: services

- `PushService`: `publicKey()`、`subscribe(principal, sub)`、`unsubscribe(principal, endpoint)`、`notify(principal, input)`（write guard → スレ・レスの存在 → 上限 → idempotency → ログ → `defer` で配信）
- 配信 `deliver(notification, recipients, sender)`: 6 並列、応答ごとに repository を更新。エラーは Result で受け、`waitUntil` の中で throw しない（rule async-error-handling.md）
- テスト: fake の repository と fake の `fetch`

### Task 5: REST と MCP

- `GET /api/web-push/key`、`POST /api/web-push/subscriptions`、`DELETE /api/web-push/subscriptions`（principal 必須）
- MCP tool `notify_humans`（`adding-hono-service-routes`）。README（`pnpm docs:tools`）、tools-list の snapshot、tour skill
- テスト: route（fake services）、MCP の入力検証とエラーの写像

### Task 6: PWA の静的ファイル

- `public/manifest.webmanifest`、`public/icons/icon-192.png` / `icon-512.png`（仮）、`public/offline.html`、`public/sw.js`
- root の head に manifest・theme-color・apple-touch-icon。SW の登録（client のみ）
- テスト: `sw.js` を node の vm で読み、fake の `self` で install / fetch（遷移の失敗で offline）/ push / notificationclick を確かめる

### Task 7: 通知ボタン

- `apps/web/src/features/push/subscription-machine.ts`（`transition` と `fx`）と browser の adapter
- `specs/push-subscription.qnt`: 不変条件「`on` のときは、ブラウザとサーバーの両方に購読がある」「サーバーへの登録が失敗したら、ブラウザの購読は残らない」
- ヘッダーに `ToggleButton`。`unsupported` / `needsInstall` / `denied` の案内
- テスト: machine の unit、browser test（fake の pushManager）

### Task 8: 仕上げ

- `scripts/generate-vapid-keys.ts`、毎時の sweep で通知ログを消す、smoke（`notify_humans` が VAPID 無しで `PUSH_UNAVAILABLE`、`GET /api/web-push/key` が 503、manifest と sw.js が配信される）
- gates: lint / typecheck / test / test:workers / browser / smoke / mutate / check:deployment-values / docs:tools
