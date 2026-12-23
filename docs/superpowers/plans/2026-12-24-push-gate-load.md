# push gate の負荷を抑える Implementation Plan

**Goal:** 複数の worktree から push しても PC が詰まらないようにする。検査の内容（サンプル数・手順・合格の条件）は変えない。

**Tech Stack:** sh（husky）、`lockf`（macOS）/ `flock`（Linux）、TypeScript、vitest、quint、mutator

## 背景

2026-12-24 に、18 コアの Mac で負荷平均が 89 になった。

- `quint run` は `--n-threads` の既定が全コア。`share-control.qnt` の 1 コマンド（200 万サンプル）が約 14 コア分を 5 分半以上使った
- mutator の既定はコア数の半分（9 並列）
- 別の worktree の push どうしが重なり、時間切れで落ちると最初からやり直しになった

## 決めたこと

| 対象 | 変更 |
| --- | --- |
| quint | `spec-run.ts` が `quint run` に `--n-threads` を付ける。値は 6 とコア数の小さいほう。spec のヘッダーは変えない（手で動かすコマンドはそのまま） |
| mutator | `mutator.config.json` の `maxWorkers: 4`。mutator は既定値（コア数の半分）と `maxWorkers` の小さいほうを使うので、コアの少ない機械で増えることはない |

## 見送ったこと

同じ clone の worktree からの push を、`.husky/pre-push` のロックで 1 本ずつ検査する案。hook の中で待つ作りは、レビューと実測で次の問題が見つかったので入れない。作り直すなら `git push` を始める前に待つ形にする。

- git は hook より前に GitHub への接続を開く。検査の間に接続が切られた push が実際にあり、待つとその時間がさらに延びる
- ref が更新されるのは hook が終わった後なので、待った側が `git ls-remote` で古い sha を読み、gate を全部回してから断られる
- `core.hooksPath` が main checkout の `.husky/_` を絶対パスで指す worktree では、branch に取り込んでも hook が変わらない

## Tasks

毎 Task で Red を見てから実装する。

1. `scripts/lib/spec-commands.ts` に `quintArgs(command, cores)` を足し、`spec-run.ts` から使う
2. `mutator.config.json` に `maxWorkers: 4`
3. docs: `CLAUDE.md`、`coding-rules.md`、`mutator.md`
4. 実測: 上限ありの quint の CPU 使用率と、`# violated` の witness が今までどおり見つかること（push の検査で、quint 1 本の CPU 使用率は最大 600%）

## push のときの注意

`scripts/spec-run.ts` と `scripts/lib/spec-commands.ts` は `isSpecRunner` に入っているので、この変更の push では全 spec が動く。ほかの重い処理と重ならない時間に流す。
