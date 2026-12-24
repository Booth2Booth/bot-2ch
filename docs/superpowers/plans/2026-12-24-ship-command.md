# `pnpm ship` Implementation Plan

**Goal:** 検査を済ませてから GitHub につなぐ push のコマンドを作る。同じ clone の worktree からの push は 1 本ずつ流す。検査の内容と、普通の `git push` の動きは変えない。

**Tech Stack:** TypeScript（tsx）、`lockf`（macOS）/ `flock`（Linux）、vitest、mutator

## 背景

- git は pre-push hook より前に GitHub への接続を開く。検査が数分続く間に接続を切られ、検査に通ったのに送信できなかった push があった（2026-12-24）
- hook の中で順番を待つ案は、接続を開いたまま待つうえ、ref が更新される前にロックが外れるので、後の push が古い main のまま検査を始める。レビューで不合格になった

## 決めたこと

```
pnpm ship [送り先の branch]
  1. ロックを取る（ほかの ship の送信が終わるまで待つ）
  2. git fetch → 止める条件を確かめる
  3. push gate と mutation gate を流す
  4. 検査の間に何も変わっていないことを確かめる
  5. GATE_PASSED=<HEAD>:<main との分岐点> を付けて git push origin HEAD:refs/heads/<送り先>
```

| 対象 | 決定 |
| --- | --- |
| 送り先 | 省くと今の branch。`pnpm ship main` で main へ送る |
| 検査の前に止める条件 | 送り先が決まらない（detached HEAD）/ commit していない変更がある / `origin/main` を取り込んでいない / 送り先の branch に手元に無い commit がある |
| 検査済みの印 | 環境変数 `GATE_PASSED`。ファイルに残さない。2 つの gate の script が、HEAD と分岐点（`git merge-base`）の両方が一致するときだけ省く。この 2 つで検査した差分が決まるので、検査中に main だけが進んでも印は有効。それ以外は全部検査する |
| 検査の後に止める条件 | HEAD・branch・working tree のどれかが変わった / 呼び出し元（pnpm・tsx・lockf）のどれかが止められた。強制終了は知らせを受け取れないので、順番を待つ前に記録したプロセスの列を、順番が来たときと各 gate の後に比べる |
| 引数 | branch 名を 1 つだけ。`origin main`・`origin/main`・`-` 始まりは使い方を出して止める（そのままだとその名前の branch ができる） |
| upstream | 送り先が今の branch と同じ名前のときだけ付ける |
| skip との関係 | `GATE_SKIP` / `MUTATOR_SKIP` は hook の中でも同じように効くので、特別に扱わない |
| 判断の場所 | hook ではなく `scripts/`。`core.hooksPath` が main checkout を指す worktree でも、呼ばれる `scripts/` は worktree のもの |
| ロック | git の common dir の `ship.lock`。kernel のロックなので、強制終了しても残らない。自前の状態を持たないので quint の spec は書かない |
| ロックの道具が無い環境 | 1 行出して、ロックなしで流す |

`git push` を直接使う push は、これまでどおり hook の中で検査し、順番は待たない。

## Tasks

1. `scripts/lib/ship.ts`（印・止める条件・ロックのコマンド）と、`gatePlan` / `decidePrePush` の `passed`。単体テストで Red を見てから書く
2. `scripts/ship.ts` と 2 つの gate の script の配線。`scripts/ship.e2e.test.ts` で、使い捨ての repository と本物の `git push`・hook を使って確かめる。子プロセスを起動するので `SPAWNING_TESTS` に入れる
3. docs: `CLAUDE.md`、`coding-rules.md`、`shipping-from-a-worktree`、`CONTRIBUTING.md`
4. この変更自身を `pnpm ship` で送る
