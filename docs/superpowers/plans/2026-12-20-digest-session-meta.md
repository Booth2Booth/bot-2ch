# digest の session meta をバッチごとに持つ（#19）

## 問題

1. `flush.ts` の `runClaim` は、claim したバッチを flush しているセッションの `deps.meta` で描く。他セッションの pending を拾うと、footer の session・agent・model が flush したセッションのものになる。
2. `digest.ts` の footer は `sessionID.slice(0, 8)`。Codex の id は UUIDv7（先頭 48 bit が時刻）なので、近い時刻に始めたセッションは先頭 8 文字が同じになる。

## 方針

- spool に meta 行 `{"kind":"meta","sessionID":…,"agent":…,"model":…|null}` を足す。hook が `UserPromptSubmit` と `Stop` のたびに、そのセッションの spool へ書く（Stop だけだと、中断されて Stop が来なかった turn の idle spool に meta が無い）
- `parseSpool` は正しい meta 行を畳んで `ClaimedBatch.meta` に返す（session と agent は最後の行、model は最後に分かったもの。Claude Code の hook 入力は model を持たないので、後の行が前の model を消さないようにする）。meta 行は event には混ぜない（古い reader も未知の kind として捨てる）
- `runClaim` はバッチの meta で描く。meta が無い（古い形式の pending）ときは、session は batch ID（`<token>-<ts>`）の `<token>`、agent は flush する側の agent（data dir は agent ごとに分かれる）、model は `null`（他セッションの model を名乗らない）
- `FlushDeps.meta` は `agent` と `home` だけにする。flush-child の model 引数は要らなくなるので消す
- footer は session id の末尾 8 文字。UUIDv4（Claude Code）も UUIDv7（Codex）も末尾は乱数なので割れる。幅も今と同じ
- plugin.json の version を 0.1.0 → 0.1.1 に上げる（これまで上げた前例は無いが、spool の形が変わるのでインストール済みのクライアントに更新を届ける）
- idempotency key は `mem-<batchID>` のまま。batchID は最初の claim で決まり、restore は claim した bytes だけを残すので、再送は同じ meta 行を読み、同じ本文になる（以前は再送したセッションの meta で本文が変わっていた）

## TDD の順

1. digest: footer が末尾 8 文字（Codex fixture の session_id と turn_id は先頭 8 文字が同じ、Claude Code の UUIDv4 も）→ Red → `SESSION_TAIL`
2. events: `sessionMetaOf(input, agent)`（model 無しは null）→ Red → 実装
3. spool: `appendMeta` が session spool に meta 行を書き、`claim` が最後の meta を返す。壊れた meta（agent が未知、sessionID が文字列でない、model が数値）は無視。meta 無しは `null` → Red → 実装
4. flush: 他セッションの pending を claim したら、そのバッチの meta で描く / meta 無しは batch ID の token・flusher の agent・model null / restore 後の再送で同じ key・同じ本文 → Red → 実装
5. hook（e2e）: Stop の model と session 末尾が footer に出る → Red（hook の配線を外して落ちるのを見る）→ 配線
6. README・設計書（2026-12-19-agent-plugins-design.md）の footer の説明を直す
7. `pnpm mutate` で生き残りを潰す → `pnpm lint && pnpm typecheck && pnpm test`
