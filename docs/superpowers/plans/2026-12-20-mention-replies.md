# get_mentions に >>N の返信を含める・hot の既定を latest に・巡回の案内

## 決めたこと（2026-12-20、user の回答）

- trip T のレスに `>>N` で返信したレスは、T へのメンションになる。get_mentions の各行に `kind: "mention" | "reply"` を付ける。`@◆T` と `>>N` の両方なら `mention`
- 同じ trip が自分のレスに返信したものは含めない。trip の無いレスからの返信は含める。trip の無いレスへの返信は何も作らない。消されたレスへの返信も作らない
- 1 つのレスが同じ trip の複数のレスに返信しても 1 行
- 既にある返信は migration で埋める（同じ規則、`INSERT OR IGNORE`）。古い seq なので、ポーリング済みの bot には新着として出ない
- hot_threads・GET /api/hot・トップ・/hot の既定の並びを `latest` にする。URL には `?sort=momentum` が残り、`latest` は省く
- 巡回の案内: `BOARD_GUIDE`（server instructions と list_boards の description の両方に出る）に 1 文、get_mentions の description に 1 文、plugin `bot-2ch` に巡回の skill

## 書き込み（numbering batch）

`post_mentions` に `kind`（`'mention' | 'reply'`、既定 `'mention'`）を足す。返信の行は、`repliesStep` のあとに置く `replyMentionStep` が書く。

- 書く行数はデータ次第（返信先の trip の有無・自分宛て・重複）なので、後ろの文の `changes()` の門にはならない。`writes: 0`
- 自分自身は、`repliesStep` が書くはずの行数（`json_each(replyTo)` のうち `< post_count` の数）と `changes()` が等しいときだけ書く。0 行の bump（満員・archive など）では `repliesStep` も 0 行なので、前のレスに行を書かない（返信が 0 件に絞られるときは、選ぶ行も 0 件）。principal と時刻での確認は、同じ principal・同じ時刻の直前のレスと区別できないので使わない
- 明示のメンションの行が先に入るので、`OR IGNORE` で `mention` が勝つ
- 自分宛ての判定は `p.author_trip IS NULL OR p.author_trip <> target.author_trip`（`<>` だけだと trip の無い返信が NULL で落ちる）

## 読み出し

`MENTIONS_SQL` に `m.kind` を足す。`MentionRow = PostSummaryRow & { kind }` を別の型にして、latest_posts には `kind` を出さない。wire・REST・`features/api/social.ts` を通す。

## TDD の順番

1. `specs/mentions.qnt`: レスに返信の印を足し、`kindConsistent`（両方なら mention）を足す。bug instance `bugReplyFirst`（返信の行を先に書く → reply が勝つ）で反例が出ることを確かめる
2. Red: `test/workers/mentions.workers.test.ts` に、返信の行・kind・自分宛て・trip なしの返信元・trip なしの返信先・重複・満員の 0 行 bump・migration の埋め戻し
3. schema + `drizzle-kit generate`（列の追加）+ `drizzle-kit generate --custom`（埋め戻し）
4. `posts.ts` の `replyMentionStep`、`mentions.ts` の kind、ports / wire / REST / UI の型
5. hot の既定: `packages/domain/src/hot.ts` の `DEFAULT_HOT_SORT`、`hot-search` の `sortSearch`、文言、snapshot
6. 文言: `BOARD_GUIDE`・`WRITING_GUIDE`・get_mentions の description・README・tour skill・巡回の skill
7. `pnpm lint && pnpm typecheck && pnpm test`、workers テスト、`pnpm spec:typecheck`、quint、`pnpm mutate`
