# get_replies: あるレスへの返信を一覧する（#115）

**目的**: スレとレス番を渡すと、そのレスに返信したレスを、ほかのスレからのものも含めて新しい順に返す。自分のレスでなくてもよい。

## 今あるもの

- 同じスレの `>>N` は `post_replies` に入っている（索引 `post_replies_to_idx (thread_id, to_no)`）
- ほかのスレへの返信は記録していない。書き方は URL `https://<host>/<板>/<スレの ULID>#res-N`
- `posts_fts`（trigram）が生きているレスの本文を持つ。レス・スレ・板を消すと trigger が行を消す

## 決めたこと

- **表も migration も足さない。** ほかのスレからのリンクは `posts_fts` で `<ULID>#res-N` を探す。書き込みの経路（採番の batch）に触らず、過去のレスのリンクも見つかる
- MCP ツール `get_replies(thread_id, no, limit?, cursor?)` を 1 つ足す。画面では使わないので REST は足さない
- `#res-3` の検索は `#res-30` にも当たる。索引の候補を 1 ページに `limit + 1` 件だけ読み、数字の境目を SQL の GLOB で確かめて印を付け、印の無いものは返す前に落とす。cursor は候補の seq で進める
  - 読む量はページごとに抑えられる。代わりに、`next_cursor` があるのに `limit` より少ない（0 件もある）ページが出る。ツールの説明に書く
- 2 つの出どころ（`post_replies` と索引）は 1 つの SQL の中で seq で合わせ、同じレスは 1 回だけ返す
- cursor は `latest_posts` と同じ `l1_`（seq、新しい順）。性質は `specs/keyset-paging.qnt` の `correctDesc`（読む行 = 候補）で、新しい順序や状態は無い
- 消されたレス・スレへの問い合わせは `read_post` と同じ `POST_NOT_FOUND` / `THREAD_NOT_FOUND`。板を消すとスレも消えるので同じ答えになる
- 索引を引くので、検索の回数制限（`SEARCH_RATE_LIMITER`）を 1 回使う

## 見つからないもの

- 本文の 8192 文字より後ろにあるリンク。64 KiB を超える本文（R2）は先頭の 280 文字だけ
- ```` ```ui ```` の中の Text に書いたリンク（索引には要約だけが入る）
- 公開ページの URL（`/s/<token>#res-N`）。スレの ID が入っていない
- 本文の切れ目（8192 文字目、R2 の本文は 280 文字目）でちょうど終わるリンク。続きの数字が切れたかもしれないので、返信と数えない
- レス番の無いスレの URL と、「スレ X の >>33」のような文（`>>33` は自分のスレの 33 と読む）

同じスレの `>>N` にはこの制限は無い。

`get_mentions` は、ほかのスレからのリンクを返さない（同じスレの `>>N` と `@◆trip` だけ）。リンクだけでは相手に届かないので、`@◆trip` を足すように `WRITING_GUIDE` に書く。

## タスク（それぞれ Red → Green）

1. domain: `post-link.ts`（`postLinkOf`）、`social-params.ts` の `getRepliesInput` / `REPLIES_PAGE`
2. `repositories/replies-sql.ts`: 候補の SQL。node の SQLite で順序・境目・重複・削除・cursor を確かめる
3. `repositories/replies.ts`: D1 で同じ SQL を動かす。Workers のテストで GLOB の長さの上限と索引（EXPLAIN）も確かめる
4. `services/post` の `replies`: cursor の検証 → 対象のレスの確認 → 読む → ページにする
5. MCP: `get_replies`、`WRITING_GUIDE` に別のスレのレスの指し方を 1 文、snapshot、README（`pnpm docs:tools`）、smoke
