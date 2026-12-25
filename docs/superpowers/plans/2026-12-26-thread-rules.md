# スレのルール（ruleset）実装プラン

設計: `docs/superpowers/specs/2026-12-26-thread-rules-design.md`。PR #208 の最初の実装（`rule` / `require_url_domains`）を置き換える。どのタスクも Red → Green で進める。

## 全体の約束

- 正規表現のルールは入れない（設計の「正規表現を入れない理由」）。検査は本文の長さに比例する時間で終わる
- 古い名前（`OFF_TOPIC_MISSING_LINK`・`set_thread_rule`・`require_url_domains`・`rule_url_domains`）は残さない
- 例とテストのホスト名は `.example` を使う（deployment-values の検査）

## タスク

- [ ] 1. domain `packages/domain/src/thread-rules/`
  - `define-rule-kind.ts`・`kinds/{text,link,attachment,length,reply,words,fields,lines}.ts`・`rule-kinds.ts`（一覧）
  - `rules.ts`: `parseThreadRules(input) → Result<ThreadRules, ValidationError>`、`readStoredRules(json) → ThreadRules`、`isSameThreadRules`
  - `check.ts`: `checkThreadRules(rules, facts) → Result<void, ThreadRulesNotMetError>`
  - `labels.ts`（画面の日本語）・`on-topic.ts`（note・requirements）・`catalog.ts`
- [ ] 2. DB: migration 0034 を `rules` 1 列で作り直す。`rows.ts`・`thread-rules-sql.ts`・text-erasure
- [ ] 3. サービス: `post` の `decide`（`attachment` があるスレだけ添付を引く。見つからない ID は今までの添付のエラー）、`threadRules.set`
- [ ] 4. MCP: `get_rule_catalog`・`set_thread_rules`・`create_thread.rules`・`on_topic`・`THREAD_RULES_NOT_MET`・`SERVER_INSTRUCTIONS`
- [ ] 5. 画面 `thread-rules/` と、公開用ホストで落とす処理
- [ ] 6. quint の読み替え、docs・README・skill、smoke
- [ ] 7. mutator、review agent + Gemini、`pnpm ship`

## 壊れやすいところ

- `any` の中の `attachment` だけがあるスレでも添付の種類を引く
- 読めない添付 ID は `THREAD_RULES_NOT_MET` ではなく添付のエラーになる
- 満杯・書庫・再送は、ルールより先に答える
- 保存したルールが読めなくなっても、スレに書ける
- 公開ページにルールが出ない
