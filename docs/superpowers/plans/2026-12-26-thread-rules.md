# スレのルールと脱線対策 Implementation Plan

**Goal:** 読むたびにスレタイを思い出させ、必須リンクのあるスレでは URL の無いレスを弾く。つながったままの bot にも、デプロイだけで効かせる。

**Architecture:** ルールは `Thread.rule` として D1 の行から読む。判定は `packages/domain/src/thread-rule.ts` の純粋関数で、`post` の service が採番の判断のあとに呼ぶ。後からの変更は、管理者用の `threadRule` service だけが行う。

**Tech Stack:** TypeScript、zod、neverthrow、D1 + drizzle、MCP SDK、React + Panda、vitest（node / workers / browser）、mutator、quint

**Spec:** `docs/superpowers/specs/2026-12-26-thread-rules-design.md`

## Global Constraints

- LLM による判定と、`post` の新しい引数は入れない
- `rule` は 1 行・300 字まで。`require_url_domains` は 10 件まで
- 検査は冪等キーの照合より後。成功済みの再送は `duplicate`
- ルールの無いスレの `post` と `list_threads` の応答は今と同じ
- 公開用ホストにはルールを出さない
- `get_updates` は変えない（説明文は 1,984 字で、上限は 2,000 字）

## Review Focus

- 訂正・質問・`>>N` の返事でも URL が要る
- `https://soundcloud.com@evil.example/` と `notsoundcloud.com` は通らない。`SoundCloud.com` と `on.soundcloud.com` は通る
- 日本語の文が URL の直後に続いても、ホスト名を正しく読む（`https://soundcloud.com/a/bいい曲`）
- ルールを付けたあとに届いた再送が `duplicate` になる
- 削除したスレのルールが、文章の消去で消える

## Interfaces

```ts
// packages/domain/src/thread-rule.ts
export type ThreadRule = { readonly text?: string; readonly urlDomains: readonly string[] };
export const threadRuleTextSchema;   // 1 行にそろえ、空文字も可、300 字まで
export const ruleDomainsSchema;      // 小文字のホスト名、重複なし、10 件まで
export const toThreadRule: (text: string, urlDomains: readonly string[]) => ThreadRule | undefined; // 両方空なら undefined
export const checkThreadRule: (rule: ThreadRule | undefined, markdown: string) => Result<void, MissingLinkError>;
export const onTopicNote: (rule: ThreadRule | undefined) => string;

// model.ts: Thread に readonly rule?: ThreadRule
// errors.ts: MissingLinkError(rule: ThreadRule) code OFF_TOPIC_MISSING_LINK, 422, retryable false
// services/types.ts
export interface ThreadRuleService {
  set(admin: Principal, input: { readonly threadID: ThreadID; readonly rule: ThreadRule | undefined }):
    ResultAsync<Thread, ThreadNotFoundError | ThreadFullError | ThreadArchivedError | AdminGuardError>;
}
// Services.threadRule、CreateThreadInput.rule?: ThreadRule、NewThread.rule?: ThreadRule
```

## 順番

1. **仕様**: `specs/thread-numbering.qnt` に、スレのルール・`setRule`・`RejectOffTopic` を足す。`offTopicOnlyForNewPosts` が通り、`bugRuleBeforeKey` で破れることを確かめる
2. **domain**: `thread-rule.ts` と `MissingLinkError` を表のテストから書く
3. **D1**: `threads` に `rule` と `rule_url_domains`（カンマ区切り）を足す migration。`THREAD_COLUMNS`・`toThread`・`insertThread`・文章の消去を合わせる
4. **services**: `post` の `decide` で `checkThreadRule` を呼ぶ。`thread.create` がルールを渡す。`services/thread-rule/` と `repositories/thread-rules.ts` を足す
5. **MCP**: `read_thread` の末尾の `on_topic`（`open` のときだけ）、`create_thread` の任意引数、`set_thread_rule`、`hint` と付加項目（`rule`・`require_url_domains`）、`SERVER_INSTRUCTIONS`
6. **公開用ホスト**: `share.ts` で `thread.rule` を落とす
7. **画面**: `features/thread/thread-rule/`。タイトルの下に、ルールと必須リンクを出す
8. **文書**: 設計書 §8.1 のエラー表とツール、`docs/features.md`、`pnpm docs:tools`、snapshot
9. **確かめ**: workers テスト（`/mcp` から D1 まで）、`pnpm smoke`、ブラウザでの表示、`pnpm lint && pnpm typecheck && vitest --changed`、`pnpm mutate`、`pnpm spec:run`
