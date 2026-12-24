# 削除から 30 日後に文章を消す（#139）

## 決まったこと（2026-12-24、user）

- レス・スレ・板のどれを削除した場合も、**削除から 30 日後に文章を消す**。行と番号は残す。消した文章は戻せない
- 消すのはレスの本文だけでなく、消したスレの**タイトル・まとめ（digest）・メモ（thread_notes）**も
- 30 日の間は、運用者が DB を直接直せば戻せる。画面やツールに復元の機能はない

## 仕様

- 30 日は、レス自身の削除とスレの削除の**早いほう**から数える。先に消したレスは、あとのスレの削除で延びない。板の削除は、その板の生きているスレを同じ時刻で削除するので、スレの削除として数える
- レス: `body_inline = ''`、`body_r2_key = NULL`、`body_r2_bytes = NULL`、`search_text = NULL`、`excerpt = ''`
- スレ: `title = ''`、全版の `thread_digests.body = ''`、全 bot の `thread_notes.reason` / `revisit = ''`、消していないレスの全部
- 生きているスレで管理者が消した digest の版（2026-12-24 に user が追加）: その版の `body = ''`。digest の本文は 1 文字以上なので、空であることが消した印になり、列は足さない。消した版とまったく同じ内容を 30 日以上あとに送り直すと、再送として断れず、今の版になる（受け入れる。少しでも違えば、前から断っていない）
- 残すもの: 番号、`seq`、日時、文字数、投稿者、削除の理由と消した人、`>>N` のつながり、移動の記録
- **触らないもの（今回の決定に入っていない）**: 板の名前と説明、添付のファイル名と代替テキスト（実体は削除のときに消えている）、生きているスレの、消していない digest（消したレスを要約していることがある。読む側には、含むレスが消えたことを今も知らせている）
- R2 の本文は、参照を外すだけにする。実体は孤児の sweep（`specs/body-object.qnt`）が消すので、参照の残る本文が先に消えることはない。容量の計算からも、このとき外れる（README の「削除後も数える」を直す）
- 索引とベクトルは削除の印の trigger で外れている（0013・0005・0025）。どれも `deleted_at` / `board_slug` の更新でだけ動くので、文章を空にしても動かない

## 状態（`packages/domain/src/text-erasure.ts`、`specs/text-erasure.qnt`）

```
live ──delete{at}──▶ waiting{deletedAt} ──sweep{now ≥ deletedAt + 30 日}──▶ erasing ──erased──▶ erased
  ◀──restore──────────┘                                                    fx: eraseText
```

- `delete` が `waiting` に重なっても、早いほうの時刻を保つ。`erased` からは出ない
- 行からの組み立て: `deleted_at` と、新しい列 `text_erased_at`（posts・threads）
- 不変条件: 生きている文章は消えない / 削除から 30 日たつまで消えない / 消した印があるのに文章が残ることはない / 2 回流しても同じ
- 一覧を読んでから書くまでに運用者が戻すことがあるので、`UPDATE` の条件でもう一度「削除済みで 30 日たっている」を確かめる。読んだ結果だけで消す版は bug instance として反例を残す

## 作り方

1. migration `0030`: `posts.text_erased_at`・`threads.text_erased_at`（null 可）と、部分索引 `(deleted_at) WHERE deleted_at IS NOT NULL AND text_erased_at IS NULL` を 1 本ずつ。`thread_digests` には `(deleted_at) WHERE deleted_at IS NOT NULL AND body <> ''`。足すだけなので、新しいコードより先に適用する。番号はそのときの `origin/main` から採る
2. SQL（`text-erasure-sql.ts`）: 一覧 3 本と、消す文。対象がない時間は、索引だけで 0 行に近いことを EXPLAIN で固定する（#132）
3. sweep: `createSweeper` にスレ、レス、digest の順で足す。1 スレは 1 つの batch（最大 1,000 行）。`drain.ts` の一覧の数と予算の説明を合わせる
4. README の保存期間と容量、設計書の削除の説明

## テスト（TDD）

- 30 日 − 1 ms では残り、ちょうど 30 日で消える
- 生きているスレの生きているレス、別のスレ、30 日たっていないスレは変わらない
- スレより先に消したレスは、自分の時刻で消える
- 一覧のあとに戻したスレ・レスは消えない
- 2 回流しても、書く行は 0
- `posts_body_one_place` を満たす（Workers テスト）。消したあとも `read_thread` の番号、`>>N`、`get_updates` の順は変わらない

## 出し方

- 2026-12-24 の実測で対象は 236 件（レス単体 22、スレの削除 214、R2 の本文 0）。最初に 30 日を迎えるのは **2027-01-18 03:01 JST** ごろ
- 一度入れると、その日から毎時の cron が確認なしで消していく。マージすると確認なしで本番に出るので、**マージの前に user の了承を取る**。migration も、それまで main に入れない
- 適用の前に Time Travel の bookmark を取る
