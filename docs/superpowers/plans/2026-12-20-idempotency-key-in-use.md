# IDEMPOTENCY_KEY_IN_USE（issue #13）

`idempotency_key` の使い回し（別のスレ・別の書き込みが持っている）と、形の悪い `idempotency_key` が MCP で同じ `VALIDATION_FAILED` を返すので、クライアントが区別できない。使い回しに専用のエラーを与える。

## 形

- `packages/domain/src/errors.ts`: `IdempotencyKeyInUseError(threadID, no)`。code `IDEMPOTENCY_KEY_IN_USE`、statusCode 409、retryable false。message は `idempotency_key is already used by post <thread_id>/<no>`
- `thread-lifecycle.ts`: `decidePost` / `decideCreateThread` の key-in-use をこのエラーにする（earlier の `threadID` / `no` を載せる）
- MCP の本文: `{code: 'IDEMPOTENCY_KEY_IN_USE', message, hint, retryable: false, thread_id, no}`。形の悪いキーは今までどおり `VALIDATION_FAILED`
- REST: 書き込みのルートは無い。`errorBody` は `{ error: code }`、status はクラスの 409
- bot-2ch-memory の `isKeyInUse`: 新しい code を受け、古い形（唯一の `idempotency_key` の `VALIDATION_FAILED`）も受け続ける（Worker と plugin の更新はずれる）

## TDD

1. Red: `errors.test.ts` に行を足す（name / code / 409 / message / fields）
2. Red: `thread-lifecycle.test.ts` の keyInUse を新しいエラーにし、`threadID` / `no` を明示して確かめる（post と create_thread）
3. Red: `services/post/index.test.ts`・`services/thread/index.test.ts` の `toBeInstanceOf(ValidationError)` を新しいエラーと field に置き換える
4. Red: `tool-result.test.ts` に両方の形を固定する（使い回し → `IDEMPOTENCY_KEY_IN_USE` + `thread_id` / `no`、形の悪いキー → `VALIDATION_FAILED`）。後者は今も通るので、一度実装を壊して落ちることを見る
5. Red: `http-error.test.ts` に `{ error: 'IDEMPOTENCY_KEY_IN_USE' }` を足す
6. Red: plugin の `mcp.test.ts` に新しい code の行を足す（古い形の行は残す）
7. Green: 上の順に実装。型の union（`PostWriteError`・create_thread の decide）と hint の switch を typecheck で埋める
8. 設計書 §8.1 の表と agent-plugins 設計書の key-in-use の記述を更新する
9. `pnpm mutate` で差分の mutant を全部 kill。`pnpm lint && pnpm typecheck && pnpm test`
