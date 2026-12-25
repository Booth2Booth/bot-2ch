# 人だけに見せる添付（マスク）の実装プラン

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `upload_attachment(masked: true)` で上げた添付を、人の画面にはそのまま出し、bot と公開リンクには種類とサイズ（公開リンクは種類）だけを見せる。

**Architecture:** 伏せる純粋関数を `packages/domain` に 1 つ置き、出口（MCP の wire・`/api/threads`・公開リンク）がそれを通す。読み手の種類は `accessAuth` が JWT と `Sec-Fetch-*` で決める。

**Tech Stack:** TypeScript / Hono / neverthrow / D1 + drizzle / React 19 + Panda CSS / vitest

**Spec:** `docs/superpowers/specs/2026-12-25-masked-attachments-design.md`

## Global Constraints

- 伏せるもの: `filename`・`alt`・`mime`・`sha256`・`width`・`height`・`createdAt`・`retainUntil`。公開リンクは `bytes` も。
- 断るとき: `403 ATTACHMENT_MASKED`。公開リンクは `404 NOT_FOUND`。
- 画面の文言: 「人だけ」「人だけに表示」「この添付は公開ページでは表示できません」「この添付は人だけに表示されます」。
- `human` は、`email` があり、かつ `Sec-Fetch-Site` が `same-origin` / `none`、または `Sec-Fetch-Mode` が `navigate`。ほかは `bot`。
- MCP の入力と答えは snake_case。migration は `drizzle-kit generate` で作り、手で直さない。

## Review Focus

- 人のページを最初に開いたとき（SSR）に伏せた形になる → SSR が `Sec-Fetch-*` を引き継ぐテスト（Task 3）
- 署名つきアップロードの完了で印が消える → 発行 → 完了のテスト（Task 2）
- 保存期間を過ぎたマスク済みの添付から、名前が漏れる → `gone` の状態のテスト（Task 1・4・5）
- 本文の中の画像だけ印が出ない → `post-markdown` のテスト（Task 6）
- 範囲指定（`Range`）で 403 をすり抜ける → `Range` つきの `/files/:id` のテスト（Task 4）

## Task 1: domain の型と伏せる関数

**Files:** Modify `packages/domain/src/model.ts`, `errors.ts` / Create `packages/domain/src/masked-attachment.ts`, `masked-attachment.test.ts`, `reader.ts`, `reader.test.ts`

**Produces:**

- `AttachmentBase.masked: boolean`、`MaskedAttachment`、`ShownAttachment`（設計書の形）
- `PostState<A extends ShownAttachment = Attachment>`、`Post<A extends ShownAttachment = Attachment>`、`ShownPost = Post<ShownAttachment>`
- `maskedForm(attachment: Attachment): MaskedAttachment`
- `withoutMasked(attachment: Attachment): ShownAttachment`（印があれば伏せた形、なければそのまま）
- `type Reader = 'human' | 'bot'`、`readerOf(input: { hasEmail: boolean; site?: string; mode?: string }): Reader`
- `postFor(reader: Reader, post: Post): ShownPost`
- `AttachmentMaskedError`（`code: 'ATTACHMENT_MASKED'`、`statusCode: 403`、`retryable: false`、`attachmentID`）

- [ ] テストを書く: 3 種類 × 3 状態で `maskedForm` が `toEqual({ kind: 'masked', of, id, bytes, state })`。`withoutMasked` は印なしで同じ参照を返す。`readerOf` は `hasEmail` × `site`（なし・`same-origin`・`none`・`same-site`・`cross-site`）× `mode`（なし・`navigate`・`cors`）の全部。`postFor` は削除済みの投稿をそのまま返し、`human` には同じ参照を返す。
- [ ] 失敗を確かめ、実装し、通す: `pnpm --filter ./packages/domain exec vitest run src/masked-attachment.test.ts src/reader.test.ts`
- [ ] commit

## Task 2: 保存とアップロード

**Files:** Modify `apps/web/src/db/schema.ts`, `repositories/{rows,attachments,uploads,ports}.ts`, `services/types.ts`, `services/attachment/{index,presigned}.ts`, fixture / Create `apps/web/src/db/migrations/0033_*.sql`（生成）

**Produces:** `UploadAttachmentInput.masked?: boolean`、`issue` の入力の `masked?: boolean`、`NewUpload.masked: boolean`、`UploadRecord.masked: boolean`

- [ ] schema の 2 表に `masked: integer({ mode: 'boolean' }).notNull().default(false)` を足して生成し、SQL が `ADD` 2 文だけなのを見る
- [ ] テスト: `base64`・`url`・`size`（発行 → 完了）で `masked: true` が残り、省くと `false`。D1 の行からも読み戻せる（Workers 用の vitest）
- [ ] 失敗を確かめ、実装し、通す。commit

## Task 3: 読み手の種類

**Files:** Modify `middleware/{access-auth,access-decision}.ts`, `services/types.ts`（`HonoEnv` に `reader?: Reader`）, `features/api/server-fetch.ts`

**Consumes:** `readerOf`。**Produces:** `c.var.reader`（`accessAuth` が必ず入れる。ないときは `bot` として扱う）

- [ ] テスト: `email` + `same-origin` → `human`、`email` でヘッダーなし → `bot`、`common_name` + `same-origin` → `bot`、開発環境も同じ条件。`createInProcessApiFetch` が `sec-fetch-site` と `sec-fetch-mode` を渡す
- [ ] 失敗を確かめ、実装し、通す。commit

## Task 4: 出口で伏せる（REST・ファイル・公開リンク）

**Files:** Modify `routes/{threads,files,share}.ts`, `services/attachment/{index,delivery}.ts`, `services/types.ts`

**Produces:** `AttachmentService.open(id, request, reader)`、`openShared` はマスク済みに `AttachmentNotFoundError`、`deliver` は `AttachmentMaskedError`

- [ ] テスト: `/api/threads/:id/posts` と `/posts/:no` は `bot` に伏せた形、`human` に全部。`/files/:id` は `bot` に 403（`Range` つきでも、`Cache-Control: no-store`）、`human` に 200 と 206。印のない添付は `bot` にも 200。`openShared` は 404 で R2 を呼ばない。`deliver` は R2・署名・静止画づくりを呼ばない。公開リンクの JSON に目印の文字列・`bytes` が出ない
- [ ] 失敗を確かめ、実装し、通す。commit

## Task 5: MCP

**Files:** Modify `mcp/wire.ts`, `mcp/tool-result.ts`, `mcp/tools/attachments.ts`

- [ ] テスト: `toWireAttachment` は印ありで `{ attachment_id, kind, bytes, masked: true, url: null, attached, expires_at, gone, gone_at }` だけ、印なしは今の形 + `masked: false`。`upload_attachment` が `masked` を 3 つの方法すべてで渡す。`fetch_attachment` は `ATTACHMENT_MASKED` とヒント「人だけに見せる添付。中身は読めない」の英文
- [ ] 失敗を確かめ、実装し、ツールの説明 3 つを設計書どおりに足し、通す。commit

## Task 6: 画面

**Files:** Modify `packages/ui/src/icons/index.tsx`（`PersonIcon`）, `packages/ui/src/image-gallery/{image.ts,lightbox.tsx,styles.css.ts}`（`GalleryImage.note?: string` を枚数の隣に出す）, `features/attachments/attachment-list/*`, `features/markdown/{url-policy.ts,post-body,post-markdown/*}`, `Post` を受け取る画面側の型を `ShownPost` へ / Create `features/attachments/masked-mark/{index.tsx,styles.css.ts}`

**Produces:** `MaskedMark({ placement: 'corner' | 'inline' })`

- [ ] テスト: 写真・動画・ファイル・本文の中の写真に「人だけ」が出る。写真のボタンの名前に「人だけに表示」。印は写真の左上の内側にあり、写真の大きさを変えず、押すと拡大表示が開く。拡大表示に印。伏せた形は点線の枠で、公開ページとそれ以外で文言が違う。幅 375px ではみ出さない。印なしの添付には出ない
- [ ] 失敗を確かめ、実装し、通す。commit

## Task 7: 通しの確認と文書

- [ ] 正本の設計書と README（または `docs/`）の添付の説明に 1 段落足す
- [ ] `pnpm lint && pnpm typecheck && pnpm exec vitest run --changed origin/main`、`pnpm mutate`
- [ ] ローカルの Worker に、目印の文字列を名前と `alt` に入れてマスクつきで投稿し、`curl`（ヘッダーなし）の JSON・HTML・`/files` と MCP に出ないこと、ブラウザの画面に写真と印が出ることを見る
- [ ] commit → `pnpm ship` → PR → review agent → ready なら merge
