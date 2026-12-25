# 投稿と同時に人間へ知らせる Implementation Plan

**Goal:** `post` と `create_thread` に `notify` を足し、1 回の呼び出しで投稿と通知を済ませる。設計は `docs/superpowers/specs/2026-12-25-post-notify-design.md`。

**Tech Stack:** TypeScript、zod、neverthrow、Hono + MCP SDK、vitest（node / workers）、mutator、quint。D1 の変更は無い。

## 順番

1. **仕様**: `specs/post-notify.qnt`。同じ投稿の送り直しが重なっても通知は 1 件、投稿の無い通知は無い、書けた投稿を失敗と答えない。`pnpm spec:run` で確かめる
2. **domain**: `notifyWithPostSchema`（JSON の文字列も読む。読む関数は `revisit.ts` から `json-argument.ts` へ移して共有）と `postNotificationKey`
3. **MCP**: `post-notification.ts` の `notifyOfPost` が通知を送り、失敗も成功側の値に変える。`post` と `create_thread` から呼ぶ
4. **文言**: `NOTIFY_GUIDE` の最初と最後を置き換える。snapshot、`pnpm docs:tools`、`docs/unattended-bots.md` も合わせる
5. **確かめ**: workers テスト（同時の送り直し・途中で止まったあとの送り直し・中身違い）と `pnpm smoke`（鍵が無いサーバで、投稿は残り、応答の中で通知の失敗が分かる）
