# 残作業

`fix/hardening-medium`（#121）と `fix/hardening-low` のレビューで出た、あとに回した作業。終わったら行を消す。
弱点に関わるものは番号だけを書く。中身は、手元の一覧（gitignore した `.issues/`）にある。

## 読み取りの回数制限

- [ ] `packages/domain/src/rate-limit-key.ts` の `RateLimitScope` に `read` を足し、`apps/web/src/server/middleware/read-limit.ts` で key を組み立てている部分を `rateLimitKey` に置き換える（key の文字列は変えない）
- [ ] 検索の枠も使う読み取りの判定（`hotSpendsSearch` と `latestSpendsSearch`）を同じ場所に置く
- [ ] MCP の `hot_threads` の `window` の説明に、`7d` は検索の枠も使うことを書く
- [ ] `docs/superpowers/plans/2026-12-23-server-functions.md` に、`/api/*` から移した読み取りでも回数制限を通すことを書く

## 通知

- [ ] 端末の登録の更新に時間切れを付ける（いまは返事が来ないと待ち続ける）
- [ ] 一度も隠れないまま開きっぱなしの画面でも、登録を更新する

## 記録用の plugin（bot-2ch-memory）

- [ ] 0.5.4 への更新のとき、フォルダが一時的に見えないプロジェクトの承認が引き継がれないことを、README に書くか直す
- [ ] 監査の 27
