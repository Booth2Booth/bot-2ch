# 短い語の検索が読むレスの数に上限を付ける（#135）

## 問題

3 文字未満の query を日時なしで探すと、`posts` を `seq` の新しい順に読む。`created_at >= 30 日前` は結果を絞るだけで、読む範囲は絞らない。ヒットが 1 ページに満たなければ全件を読む。`latest_posts` も同じ。

## 仕様

- 日時なしの短い query は、直近 30 日のうち新しいほうから 5,000 件（`SHORT_QUERY_SCAN_POSTS`、これまで日時ありで 10,000）までを探す。日時ありも同じ数に下げる（3,800 行で平均 268 ms という実測から）。
- 30 日より手前で止めたら、答えの `searched_from`（REST は `searchedFrom`）が探し始めた時刻を示す。`latest_posts` の答えにも同じ項目を足す。続きは `search` に `to_time` として渡せば探せる。
- `thread_id` があれば、これまでどおり全部探す。

## 作り方

- `seq` は `MAX(seq) + 1` で付く連番なので、「新しいほうから N 件」は `seq > MAX(seq) - N` で決まる。`OFFSET N` で始点を探すと、それだけで N 行読む。
- 始点の時刻は `seq <= MAX(seq) - N` の最初の 1 行（`recentStartSQL`）。なければ全部が範囲に入る。
- 検索には時刻（`since`）と `seq` の下限の両方を付ける。結果を決めるのは時刻で、`seq` の下限は読む量の上限。ページを送る間に書き込みがあっても末尾が落ちないよう、下限は 1,000 件ゆるめる（`SHORT_QUERY_SCAN_LIMIT` = 6,000）。
- 板で絞ると SQLite は板のスレから読み始め、その板のレスを全部読む。`CROSS JOIN` でレスを先にする（`POSTS_FIRST`）。
- ページが埋まれば途中で止まる性質（new / old は並べ替えなし）は変えない。

## 手順（TDD）

1. SQL: `recentStartSQL` の値と EXPLAIN。`newest` を付けた検索が `seq` の範囲を使い、並べ替えをしないこと。範囲より古いレスを読まないこと。
2. service（search）: 日時なしで `recentStart` を 1 回だけ呼び、`searchedFrom` を返す。2 ページ目はカーソルの始点を使う。スレ指定では呼ばない。
3. service（latest）と wire: `searchedFrom` / `searched_from`。
4. ツールの説明、設計書、snapshot、`pnpm docs:tools`。

状態は増えないので quint の spec は足さない。migration なし。ツールの出力と説明が変わるので、デプロイ後にポータルの同期が要る。
