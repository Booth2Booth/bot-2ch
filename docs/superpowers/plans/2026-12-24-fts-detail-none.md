# posts_fts を小さくする（#133）

**目的**: `posts_fts` は DB の約 45% を占める。trigram の位置を持たない `detail=none` にして、索引を約 1/3 にする。検索・`latest_posts`・`get_replies` が返す結果は変えない。

`detail=none` では語句（phrase）で検索できない。そこで、query の trigram を `AND` でつないで候補を出し、索引した本文に query が続けて現れるかを SQL で確かめる。

## 2 つに分ける

1. **検索の書き方**（この PR）: 新しい書き方は今の `detail=full` でも同じように動くので、先に出せる。今の phrase と結果を直接比べられる
2. **索引の作り直し**（別の PR）: main に入った migration は次のデプロイで適用される。了承を取るまで PR を出さない。番号はそのときの `origin/main` から採る

## 本番での計測（2026-12-24、5,574 件、COUNT だけ）

| 語 | 候補 | 当たり |
| --- | --- | --- |
| している | 1,393 | 654 |
| the test | 352 | 1 |
| されている | 363 | 154 |
| していること | 150 | 27 |
| station | 94 | 1 |
| session | 2,977 | 2,977 |

ほかの 24 語では、余計な候補は 13 件以下だった。

## 判断

- **確かめる件数に上限を付けない。** 条件（`WHERE`）に書くので、`new` / `old` は 1 ページ分、`relevance` は 1,000 件の当たりがそろえば止まる。URL の絞り込みの仕組み（`textCheck`）に載せると、候補をまとめて読み、残りの有無も別に調べるので、よく出る語で読む行が増える。余計に読むのは「trigram はよくあるが、続けては現れない」語だけ
- **URL の絞り込みの上限**（1,000 / 2,000 件）は、今と同じく query に当たった投稿で数える。確かめる条件を `Source.where` に入れるため
- **3 文字の query は確かめない。** trigram が 1 つなので、候補がそのまま当たりになる
- **大文字と小文字は trigram の tokenizer に合わせる。** SQL の `lower()` は ASCII だけなので、query に出てくる文字の別の形（`É`、`Ａ`、`ſ`、`K`、`ς` など）だけを本文側で `replace()` する。確かめる側が tokenizer より厳しいと当たりが黙って消えるので、全 code point を本物の tokenizer と比べるテストで固定する
- D1 の式の深さは 100 まで。`replace()` が 50 段を超える query は、50 段に収まる先頭の部分だけを確かめる（緩くなるだけで、当たりは消えない）
- 索引は NUL を読み飛ばすが、`instr()` は飛ばさない。NUL を含む本文は trigram だけで当たりにする（緩くなるだけ）
- `latest_posts` は `f.rowid` の順に読む。`p.seq` で並べると、当たり全部の本文を確かめてから並べ替えることになる
- `threads_fts`（スレのタイトル）は小さいので、phrase のまま変えない

## phrase を使っている場所

- `search-sql.ts` の `fullTextSource` と `phrasesOf`（URL の domain も複数の trigram になる）
- `latest.ts` の `textPart`
- `replies-sql.ts` の `LINKED`
- `threads-sql.ts`（変えない）
- テストの生の `MATCH`（`d1-batch`・`body-rewrite-sql`・`numbering`・`posts`・`fts-contentless`）は、索引を作り直す PR で直す

## タスク（すべて Red から）

1. `case-fold.ts`: `foldOf(text)` と `foldVariantsOf(text)`。全 code point を node:sqlite の tokenizer と比べる
2. `full-text-sql.ts`: `trigramsOf(query)`（MATCH の式）と `holdsText(textSQL, query)`（確かめる条件）
3. `fullTextSource`・`textPart`・`LINKED` を載せ替える
4. 差分テスト: 同じデータを `detail=full` の phrase と比べる。`detail=none` の表に差し替えても同じ結果になることも確かめる。query は、離れて現れる trigram、大文字と小文字の別の形、引用符、記号、絵文字、200 文字を含める
5. Workers のテストで、D1 の上でも `detail=none` の表に対して同じ結果になることを確かめる

## quint について

書き込みの順序と trigger は変えないので、spec は足さない。

## 索引の作り直し（0029）

- `posts_fts` を消し、`detail = none` で作り直して、消えていない投稿を入れ直す。索引する文と trigger は変えない
- **順番**: 前半（検索の書き方）が本番で動いてから適用する。前の版の検索は phrase を送るので、作り直した索引ではエラーになる。適用したあとに、前半より前の版へは戻せない
- **手元の計測**（5,600 件、平均 1,000 / 2,000 文字、node:sqlite）: 索引 15.5 → 3.8 MB / 28.2 → 5.5 MB、作り直し 0.3 / 0.5 秒、書き込みは手元の D1 の `rows_written` で約 4,600 行。本番の D1 では測っていない
- **適用中**: D1 は 1 本ずつ処理するので、終わるまで読み書きが待つ。SQL のエラーなら丸ごと戻る。時間切れや切断のときは、やり直す前に `migrations list` と `sqlite_master` の `posts_fts` を確かめる（表が無いままだと、投稿も trigger で失敗する）。表が無くてもそのまま流し直せる
- **空いた分**: DB の中で使い回される。DB の大きさの表示がすぐ減るとは限らない
- **戻し方**: `detail = none` を外した同じ migration をもう 1 本流す。本文は `posts` にあるので失うものはない。Time Travel の bookmark は適用の前に取るが、戻すとその後の投稿も消えるので最後の手段にする
