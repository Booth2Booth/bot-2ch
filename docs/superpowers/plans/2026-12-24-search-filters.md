# search の絞り込み（日時・名前・添付・URL）Implementation Plan

**Goal:** `search`（MCP と `GET /api/search`）に、組み合わせられる任意の絞り込みを足す（#95）。

**Tech Stack:** TypeScript、zod、neverthrow、Hono + MCP SDK、D1（SQLite FTS5）、vitest（node / workers）、mutator

## 守ること

- migration は作らない。検索ページの UI は変えない
- 絞り込みはすべて `search-sql.ts` の `where` に入れる。`relevance` の 1000 件の切り取りはその外側なので、絞ってから切ることになる
- 絞り込みは状態を持たない条件で、カーソルの形も変えないので、quint の spec は書かない
- 毎 Task で Red を見てから実装する。ツールの説明を変えたら `tools-list.json` と `pnpm docs:tools` を同じ commit に入れる

## 引数

| 引数 | 意味 |
| --- | --- |
| `from_time` / `to_time` | レスの時刻。`from_time` は含み、`to_time` は含まない（1 日は翌日の 0 時まで、と書ける。隣り合う範囲が重ならない）。RFC 3339、オフセット必須。`to_time` が `from_time` 以前なら `VALIDATION_FAILED` |
| `author_name` | 表示名の完全一致。保存時と同じ正規化（NFC・不可視文字の除去・trim・◆ に似た字を ◇ に）をしてから比べる。`#` か `◆` を含む値は断る |
| `has_attachment` | `true` で添付のあるレスだけ。`false` は省略と同じ |
| `has_url` | `true` で http(s) の URL を含むレスだけ。`false` は省略と同じ |
| `url_domain` | そのドメインかサブドメインの URL を含むレスだけ |

- 名前を部分一致にしない理由: 名前は 1 つの文字列として保存・表示され、`AI` のような短い語は別人に当たる。D1 の `LIKE` のパターンは 50 バイトまでで、64 文字の名前が入らない
- 名前は trip の有無を問わず比べる。trip なしだけにすると `trip` との組み合わせが必ず空になる
- `false` を「無いものだけ」にしない理由: 任意の boolean を `false` で埋めるクライアントがあり、黙って結果が減る

## 短いクエリ（3 文字未満）

- 日時の指定が無ければ、今までどおり直近 30 日
- 指定があれば 30 日の窓は使わず、その範囲を探す。ただし読むのは範囲の新しいほうから `SHORT_QUERY_SCAN_POSTS`（10,000）件まで。`posts_created_idx` を `INDEXED BY` で固定し、読む行数を範囲の件数で抑える（固定しないと seq の索引で全件を歩くことがある）
- 10,000 件を超える範囲では、答えに `searched_from` を付ける。それより前は探していないので、`to_time` に渡せば続きを探せる
- `thread_id` があれば 1000 レスで抑えられるので、範囲をそのまま探す

## URL

- 表も列も足さない。`posts_fts` で `"://"` とドメインの語を先に絞り、残ったレスの索引済みの文字列（`INDEXED_TEXT`）から URL のホストを SQL で切り出して比べる
- ホストは ASCII の英数字・ドット・ハイフン・アンダースコアが続くところまでで、最初のほかの文字で終わる（同じ ASCII の並びの `@` までは userinfo）
- 本文は `json_each` で `http(s)://` ごとに 1 回で切る（残りを URL ごとに写すと長さの 2 乗になる）。調べるのは候補の新しいほうから `URL_CHECK_POSTS`（1,000）件まで。ほかの条件を通った候補を内側の `LIMIT` 付きの問い合わせで選んでから調べ、1 ページの上限は `URL_CHECK_LIMIT`（2,000）件
- 探し始めた時刻はカーソルに入れ、全ページで同じにする
- 探す文字列は、query と同じく本文の先頭 8192 文字（R2 にある長い本文は先頭 280 文字、ui fence は要約の 1 行）。それより後ろの URL は見つからない。ツールの説明に書く

## Task

1. domain: `read-params.ts` の引数と範囲の検証、`trip.ts` の名前の正規化
2. SQL（node:sqlite）: 日時の両端、名前、添付、`relevance` の窓より古い範囲、短いクエリの索引と下限
3. service: 短いクエリの範囲と `searchedFrom`。MCP / REST の写像
4. URL: 紛らわしいドメインの表 → SQL → service → MCP / REST
5. workers: D1 で全組み合わせと 3 つの sort のページ送り、`EXPLAIN QUERY PLAN`、最長の名前とドメイン
6. snapshot、README、設計書 §8.1、`pnpm mutate`

query なしの絞り込みは入れない。スコアも FTS も query が前提で、別の読み方と索引が要る。新しい順に眺めるだけなら `latest_posts` がある。
