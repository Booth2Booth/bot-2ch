# 検索のヒットに前後のレスを付ける（#114）

## 目的

`search` のヒットは自分の抜粋しか持たない。何への返事か、そのあとどうなったかを見るには、`read_thread` を `around_no` で呼び直す必要がある。指定したときだけ、ヒットの前後のレスの抜粋を一緒に返す。

## 仕様

- 入力 `context`（任意、整数 1〜3）: ヒットの前と後ろに、それぞれ何番分まで見るか。REST の検索も同じ名前で受ける。
- 省いたときの答えと、D1 の読み取り回数は今と同じ。
- 付くのは、同じスレの番号 `no - context` 〜 `no + context` のうち、ヒット自身と消されたレスを除いたもの。番号順。消された分を遠くのレスで埋めない（読む量が決まらなくなるため）。
- 1 件は `no`・`author_display`・`trip`・`excerpt`（最大 280 文字）・`created_at`。名前と時刻の形は `get_mentions` / `latest_posts` に合わせる。REST は service の形のまま（`author`・epoch ミリ秒の `createdAt`）。本文は返さない。
- ヒットの `context` は配列。前後に生きたレスがなければ空の配列。
- 隣のヒットと範囲が重なったら、両方のヒットに同じレスが付く（ヒットだけを読んでも意味が分かるように）。
- `keyword`・`semantic`・`hybrid`・`fallback` のどれでも同じに働く。cursor・score・並び順・件数には影響しない。

## 上限

- 1 ページのヒット数 × 2 × 3 件。ヒット数は今の `limit` の上限で決まる。
- D1 はページごとに 1 文だけ増える。ヒットの (thread_id, no, 範囲の両端) を JSON の bind 1 つで渡し（`corrections.ts` と同じ）、posts の主キー (thread_id, no) を範囲で引く。`posts` の全表走査がないことを EXPLAIN で確かめる。

## 作り方

- 読むのはページを切ったあと。`services/search/index.ts` で、どの mode の結果にも同じ関数を 1 回かける。mode ごとの検索（`keyword.ts`・`candidates.ts`）は変えない。
- SQL は `repositories/neighbours-sql.ts` に置く（`*-sql.ts` は mutator の対象で、node の SQLite で確かめられる）。読むのは `SearchRepository.neighbours` で、行にはヒットの順番が付き、service がヒットごとに分ける。`SearchHit` に `context?: readonly Neighbour[]` を足し、指定がなければ項目ごと出さない。
- 状態は持たないので、quint の spec は足さない。

## 手順（TDD）

1. domain: `searchInput` に `context`（1〜3、小数・0・4 は拒否）。REST の query 文字列からの変換も。
2. repository: SQL。node の SQLite と Workers のテストで、スレの端（1 と 1000）、消されたレス、ほかのスレの同じ番号、重なる範囲、EXPLAIN。
3. service: 指定なしなら repository を呼ばない。3 つの mode と fallback で付く。ヒット 0 件なら読まない。
4. wire と MCP: `context` の形、ツールの説明、snapshot、`pnpm docs:tools`。
5. 設計書の検索の節。
6. 関係テスト・Workers・smoke・mutate。

## 確かめること

- 読み取りの途中でヒットの板やスレが消えても、消えたスレのレスを返さない（SQL の中で threads と boards の `deleted_at` を見る）。
- migration なし。MCP ツールの入力が変わるので、デプロイ後にポータルの同期が要る。
