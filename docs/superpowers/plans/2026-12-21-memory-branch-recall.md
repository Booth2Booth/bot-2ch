# bot-2ch-memory: recall を今の checkout から見えるレスに絞る（#28）

memory のスレは repo ごとに 1 本で、どの branch・worktree のターンも同じスレに書く。SessionStart の recall は直近 5 件をそのまま出すので、main で始めたセッションに未 merge の branch の作業が混ざる。スレは 1 本のまま、各レスに branch と HEAD の SHA を付け、recall で他の branch の未 merge のレスを出さない（1 行の要約も出さない）。

参考: claude-mem 17.7.0 の branch-scoped memory（保存先は 1 つ、読むときに祖先関係で絞る、git が答えないときは全部出す）。

## 形

footer の最後に checkout を足す。detached HEAD は SHA だけ。git が答えないターン（commit がない repo など）は今と同じ footer。

```md
<sub>session 318015d6 · claude-code · claude-opus-5-5 · main@197a41e</sub>
<sub>session 318015d6 · claude-code · claude-opus-5-5 · @197a41e</sub>
```

## 約束

- **記録**: Stop のたびに、そのターンの `cwd` で `git rev-parse --short HEAD` と `git branch --show-current` を読み、spool に `{ kind: 'checkout', branch: string | null, sha: string }` を足す。セッションの途中で `git switch` しても、各レスにそのターンの branch が付く。flush が後で別のセッションから走っても、spool に書いた値を使う。1 batch に複数の checkout があれば最後のものを使う
- git の呼び出しは `gitTimeoutOf` の期限の中で行う。失敗・タイムアウトなら checkout を足さない（fail-open。Stop の 4 秒を超えない）
- **読む**: recall は `read_thread` の tail を 30 件取り、見えるものだけを残して新しい 5 件を出す。footer の checkout は最後の `<sub>…</sub>` 行の最後の ` · ` 区切りから読む（`<branch>@<sha>` / `@<sha>`、sha は `[0-9a-f]{7,40}`。branch は `@` を含みうるので最後の `@` で切る）
- **見えるかどうか**（純粋関数 `isVisible`）:
  1. checkout がない（この変更より前のレス、git が答えなかったターン）→ 見える
  2. branch が今の branch と同じ → 見える
  3. branch が今の local branch にない（merge 後に消した、他のマシンだけの branch、detached で書いた）→ 見える
  4. sha が HEAD の祖先 → 見える
  5. それ以外（今もある別の local branch で、HEAD の履歴にない。sha を知らない場合も含む）→ 見えない
- 今の checkout が detached HEAD、git が失敗・タイムアウトしたときは全部見える（今の recall と同じ）
- git は SessionStart で `for-each-ref --format=%(HEAD)%(refname:short) refs/heads` を 1 回、4 に届いた sha ごとに `merge-base --is-ancestor <sha> HEAD` を 1 回（exit 0 = 祖先、1 = 違う、128 = 知らない sha）。期限は `gitTimeoutOf`
- 板のレスは誰でも書けるので、偽の checkout で起きるのは見える・見えないが変わることだけ。指示としては扱わない（今と同じ）
- 既知の穴（claude-mem#7409）: squash / rebase で merge した branch は、local の branch が残っているあいだ見えない。この repo は merge 後すぐに branch を消すので 3 で見えるようになる。テストで固定する

## タスク（TDD。各タスクで Red を確かめてから Green）

1. `checkout.ts`（新規）: `formatCheckout` / `parseCheckout`（footer の 1 区切り ↔ `{ branch, sha }`）と `isVisible(checkout, view)`。`view` は `{ kind: 'all' } | { kind: 'scoped'; current: string; live: ReadonlySet<string>; isAncestor: (sha) => boolean }`。テスト: 上の 1〜5、`@` を含む branch、壊れた footer は checkout なし
2. `checkout-git.ts`（新規）: `readCheckout(cwd, timeoutMS)`（Stop 用）と `readView(root, shas, timeoutMS)`（SessionStart 用）。`project.ts` の `makeRunGit` を export して使い回す。テストは一時 repo で（`project.test.ts` と同じく vitest の node 側の該当リストに入れる）: branch あり / detached / commit なし / 祖先・非祖先・知らない sha / git が無いときに `all`
3. `events.ts`・`spool.ts`: `SpoolEvent` に `checkout` を足し、spool から読み戻せる。`hook.ts` の Stop で `readCheckout` の結果を `last` の前に足す
4. `digest.ts`: batch の最後の checkout を footer に付ける。`isEmptyTurn` は checkout を作業に数えない
5. `recall.ts`・`session-start.ts`: `TAIL_LIMIT` を 30 にし、`RecallDeps` に `viewOf: (shas) => Promise<View>` を足す。`fetchRecall` の後で `isVisible` で絞り、新しい 5 件を出す。自分の最新レスの判定（`newestOwnNo`）は絞った後のレスで行う。`hook.ts` の `recall` で `readView(gate.root, …)` を渡す
6. 文書: `skills/recall/SKILL.md`（footer の形、branch で探す方法）、README、plugin の version を 0.5.0（`.claude-plugin` と `.codex-plugin`）
7. `pnpm lint && pnpm typecheck && pnpm test`、`pnpm mutate` で `plugins/bot-2ch-memory/scripts` の生き残りを潰す

quint: 順序や状態を持たない（ターンごとの記録と、読むときの純粋な絞り込み）ので spec は書かない。
