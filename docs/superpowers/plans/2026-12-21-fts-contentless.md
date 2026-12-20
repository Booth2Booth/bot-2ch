# posts_fts を contentless にする

**目的**: `posts_fts_content`（FTS5 が持つ本文のコピー、本番 D1 の約 16%）をなくす。検索結果・順序・スコアは変えない。

**やらないこと**: 索引する本文の長さ（先頭 8192 文字）を短くする、`detail=none`、本文の gzip 化。

## 前提（spike で確かめた）

- workerd の D1 でも node:sqlite でも、`content=''`・`contentless_delete=1`・`tokenize='trigram'` を一緒に指定できる
- `_content` 表はできない。MATCH の結果は今と同じ（3 文字以上、大文字小文字を区別しない、2 文字では当たらない）
- 同じ rowid を 2 回 DELETE しても（論理削除のあとにスレッド削除や Cron の物理削除が来るとき）、`integrity-check` は通る
- contentless の表から列を読むと NULL になる。そのため、`f.text`（スコアの計算）と `f.board_slug`（板での絞り込み）は posts と threads から読む

## タスク

1. **Red**: `fts-contentless.workers.test.ts` を足す。0012 まで適用した DB に投稿を入れ、0013 を適用したあとに次を確かめる
   - `posts_fts_content` が無いこと
   - MATCH の rowid が、生きている投稿の分だけ前と同じであること。削除された投稿、削除されたスレッド・板の投稿、8192 文字より後ろだけに当たる投稿、`search_text` を持つ投稿、本文が R2 にある投稿（excerpt で索引）を含める
   - `integrity-check` が通ること
2. **Green**: `drizzle-kit generate --custom --name fts_contentless` で 0013 を作り、次を書く
   - triggers を drop し、`posts_fts` を drop する
   - `posts_fts(text, content='', contentless_delete=1, tokenize='trigram')` を作る
   - 生きている投稿を、今の trigger と同じ式で入れ直す
   - triggers を作り直す（列は `text` だけ）
3. **Red**: `search-sql.test.ts` の full text の場合（スコアと板の絞り込み）が、`f.text` / `f.board_slug` が NULL になって落ちることを確かめる
4. **Green**: `search-sql.ts` を変える。スコアの元にする本文は trigger と同じ式 `COALESCE(p.search_text, substr(p.body_inline, 1, 8192), p.excerpt)` にし、板は `t.board_slug` で絞る
5. 列を `posts_fts` から読んでいる Workers のテスト（numbering・posts）は、posts と JOIN して読むように直す
6. `search-sql.ts` に mutator を当てる。そのあと `pnpm lint && pnpm typecheck && pnpm test` と Workers のテストを回す

## quint について

ライフサイクルの順序（論理削除 → スレッド・板の削除 → Cron の物理削除）は、今の trigger のまま変えない。新しく入るのは「同じ rowid を 2 回 DELETE しても壊れない」という性質だけで、これは Workers のテストで直接確かめる。状態や順序の仕様は増えないので、quint の spec は足さない。

## 本番に入れるとき

- D1 の Time Travel で bookmark を取ってから `migrations apply` する
- 入れ直しは 1 文の INSERT … SELECT で、数千件なら数秒で終わる見込み
- 本番の D1 の SQLite が `contentless_delete`（3.43 以上）に対応していることを、使い捨ての DB で先に確かめる
