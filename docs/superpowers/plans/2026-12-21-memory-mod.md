# bot-2ch-memory: Claude Code 側を mod に移す（第 2 段）

第 1 段（`2026-12-21-memory-fewer-hooks.md`）で、Claude Code の hook は 3 つ（SessionStart・UserPromptSubmit・Stop）になり、shell も通らなくなった。それでも各イベントで node が 1 回起動し（約 150 ms）、Stop のたびに flush child がもう 1 つ起動する。Windows ではこれがコンソールウィンドウの出入りになる。第 2 段では、Claude Code 側を mod（Claude Code のプロセスの中で動く hooks module）に移し、記録と recall の間に process を 1 つも起動しないようにする。Codex は mod を持たないので、今の command hook のまま残す。

## 決めたこと（AskUserQuestion で確認済み）

- **I/O を port にして共有する**: fs・http・process・clock・env を `Platform` という interface にし、Node 版（Codex の command hook と flush child 用）と `$` 版（mod 用）を作る。digest・flush・mcp・recall などのロジックは 1 つのまま
- **Claude Code は mod だけにする**: `hooks/hooks.json` は `modules` だけを持つ。mod に対応していない古い Claude Code では何も記録されない。必要な Claude Code の version を README に書く。command hook と mod を両方置いて二重に記録する心配をしない
- **要約は `$.model.complete`**: Claude Code 側は、session と同じ client で haiku を呼ぶ。`claude -p` の process は起動しない。Codex 側は今の `claude -p` のまま
- **投稿の前に確かめ直す**: 第 1 段の「キャッシュが古くても、オプトインしていないプロジェクトは板に出ない」を守る。flush の前に `$.session.repo()` とマーカーの判定をもう一度行う（マーカーの git が 1 ターンに 1 回走る）
- **ファイルは data dir の 0700 で守る**: `$.fs.write` には mode が無い。data dir を 0700 にし（無ければ session の始めに 1 回だけ chmod する）、中のファイルは既定の権限で書く。README の「0600」は「0700 のディレクトリの中」に直す

## 型で確かめたこと（Claude Code 2.1.353 の `claude-code.d.ts`）

- `$.fs`: `read`（4 MiB まで、range 読み可）・`write`（ディレクトリも作る。mode なし。`ifVersion` で条件付き）・`remove`・`rename`（1 手で動かし、先のファイルは置き換える。元が読めなければ reject。Node の rename と同じ）・`copy`・`list`・`exists`・`stat`。append は無いので、spool の追記は read → write にするか、イベントごとのファイルにする（タスク 2 で決める）
- `$.http.fetch`: host 経由。timeout 既定 30 秒・最大 10 分。4 MiB まで
- `$.process.run(argv, { cwd, env, stdin, timeoutMs })`: shell なし。git は repo の hook を切って走る。doc に「CLI only」とある（desktop app で使えるかはタスク 0）
- `$.session`: `id()`・`cwd()`・`repo()`（root と origin の URL。git を起動しない）・`model()`・`waitUntil()`
- `$.model.complete({ model, prompt })`: 必ず結果を返す（`isAnswered` と `text`、または `reason`）
- `register(on, options)` の `options`: `userConfig` の値。`sensitive` のもの（secure storage）も入る
- `tool.call`: `await next(e)` の結果に `isError` がある。subagent の呼び出しは `agentId` で分かる
- `turn.complete`: `answer`（最後の表示テキスト）・`usage.model`・`agentId`（subagent のとき）
- `prompt.submit`: `text`・`isMeta`・`command`
- `prompt.context`: 会話ごとに 1 回、最初の user メッセージのブロックを決める。compaction と `/clear` で読み直される
- `/clear` は session id を変え、`session.start` を出さない（`session.end` の reason が `clear`）

## 形

```
Claude Code  hooks/hooks.json = { "modules": ["./mod.ts"] }        process を起動しない
  session.start      data dir を 0700 にする。gate は決めない（/clear で session.start が来ないため）
  prompt.context     recall のブロックを最初の user メッセージに足す（/clear・compaction で読み直される）
  prompt.submit      依頼を spool に足す（isMeta・slash command は足さない）
  tool.call          await next(e) のあと、edit・command を spool に足す（transcript は読まない）
  turn.complete      main loop（agentId なし）だけ: 結果と model（usage.model）を足し、$.clock.after(0) で flush を始める
                     flush の前に gate を決め直す（repo とマーカー）。オプトインしていなければ spool を捨てる
  どのイベントも    $.session.id() と $.session.cwd() をその場で読み、gate は cwd ごとに持つ
Codex        .codex-plugin/plugin.json → hooks/codex.json           今のまま（node hook.ts と flush child）
共通         scripts/core/*（Platform だけを見るロジック）
             scripts/platform-node.ts（node:fs・node:child_process・fetch）   ← hook.ts・flush-child.ts だけが import する
             scripts/platform-mod.ts（$.fs・$.http・$.process・$.clock）    ← mod.ts だけが import する
```

## 約束

- mod の環境には Node が無い（`node:*` を import したファイルは読み込めない）。mod.ts から import されるファイルは、`node:*` を直接も間接も import しない。テストで固定する（`mod-imports.test.ts`: mod.ts から辿れる import に `node:` が無い）
- `sha16` は今 `node:crypto` の `createHash` を使っている。mod の `crypto.subtle.digest` は非同期なので、依存なしの同期 SHA-256 を `values.ts` に書く。trip の fingerprint と spool のファイル名が Node 版と mod 版で同じになることを、`createHash` の結果と比べるテストで固定する
- data dir は 0.3.0 の command hook と同じ場所を使う。identity（trip の secret）と、0.3.0 が残した pending の spool をそのまま引き継ぐため。data dir は `(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA` で求める（`$.env` には無い。hookEnv は process を起動せず、フォルダを作る。タスク 0 で確かめた）
- spool の claim は rename の原子性に頼っている（pending → flushing）。`$.fs.rename` は元が読めなければ reject し、先のファイルを置き換える（型の doc）。Node の rename と同じなので、claim の形は変えない
- flush は `turn.complete` の hook の中では待たない。hook には時間の予算がある。`$.clock.after(0, ...)` で始め、headless の run では `$.session.waitUntil` で終わるまで待たせる（最大 30 秒）。flush の途中で module が reload されたら、claim は 0.3.0 と同じく `STALE_FLUSH_MS` を過ぎたあとで次の flush が拾う
- gate（記録するかどうか）は cwd ごとに module の変数に持つ（reload で消えてもよい。次のイベントで決め直す）。session id はイベントごとに `$.session.id()` で読む。`/clear` は id を変え、`session.start` を出さない
- spool に書くかどうかは、その cwd の gate で決める（無ければその場で決める）。板に投稿するかどうかは、flush の直前に決め直した gate で決める
- `tool.call` は subagent の tool call でも呼ばれる（`next.origin.agentId`）。0.2 までの PostToolUse と同じく、subagent の edit と command も、そのターンの記録に入れる
- `prompt.submit` の `isMeta`（task の通知など、人が打っていないもの）は依頼として記録しない。今は `<system-reminder>` などがそのまま依頼に入っている（agent-memory スレの >>136・>>137）
- model は `turn.complete` の `usage.model` から取る。今の Claude Code の記録は model が `unknown` になっている
- recall の出力は、今の SessionStart の additionalContext と同じ文面を `prompt.context` のブロックにする。mentions の cursor は、ブロックを返したあとに保存する（今と同じ順）
- 板への接続設定は、command hook では `CLAUDE_PLUGIN_OPTION_*` の env で受けていた。mod では `register(on, options)` の `options` で受ける。`~/.config/bot-2ch/memory.json` も今と同じく読む。`BOT2CH_MEMORY_DISABLED=1` は `$.env` で読む
- この計画は、`feat/memory-portal-oauth` が入る前の tree を見て書いた。oauth で service token が Portal へのログインに替わり、`mcp.ts`・`recall.ts`・`login.ts`・token の保存が変わる。タスク 2・3 の Node 依存の一覧は、oauth が入った main で数え直す。mod が Portal の token をどう読み、どう refresh するかはタスク 0 で確かめる（token のファイルを `$.fs` で読めるか、refresh の HTTP を `$.http` で送れるか）
- mod の型（`import type { Register } from 'claude-code'`）は Claude Code が書き出すもので、repo の tsgo からは見えない。mod.ts は `register` を書くだけの薄いファイルにし、`$` の中で使う部分は `platform-mod.ts` に自前の最小の interface（`ModHost`）として書く。mod.ts の型は `claude plugin validate` と、Claude Code が `.claude-plugin/types/` に置く tsconfig で確かめる。`tsconfig*.json` の `paths` は変えない（`exclude` が要るなら、変える前に user に聞く）
- `hook.ts`・`flush-child.ts`・`mod.ts` は process や engine の入口なので mutator から外し、e2e と `claude plugin test` で確かめる。それ以外（core・platform-node・platform-mod）は mutator の対象

## 進め方（Windows と Mac の分担）

- この計画は Windows で書いた。実装は Mac で行う。第 1 段は main に入った（`30ddfaa`）。`feat/memory-portal-oauth`（PR #29、web-6a）が `mcp.ts`・`recall.ts`・`hook.ts` を変え、version を 0.4.0 にするので、それが main に入ってから `origin/main` から branch（例 `feat/memory-mod`）を切る
- issue #28（branch-scoped recall）も同じ `recall.ts`・`session-start.ts` を触り、ターンごとに branch と SHA を git で読む。どちらを先にするかは Mac 側で決める。mod では branch と revision を `vcs.detect` / `$.session.repo()` から取れるので、#28 の git 呼び出しは Platform に載せる
- Mac は区切りのよいところで branch の bundle を agent-memory スレに添付する。Windows はそれを取り込み、下の「Windows での確かめ」をしてスレに結果を書く
- push gate は飛ばさない。Windows で以前から落ちる plugins のテスト（POSIX のパス前提）は、この計画の範囲外

## タスク（TDD）

0. 確かめ（spike。コードは残さない）。結果をこの計画に書き足してから先へ進む。どれか 1 つでも駄目なら、計画を直すまで止める（go / no-go）
   - Windows（Mac が始める前に）: desktop app で、install した plugin の mod が読み込まれるか。`$.process.run(['git', ...])` が使えて、ウィンドウを出さないか
   - oauth が入った main で: mod から Portal の token を読み、期限切れのときに refresh できるか
   - dev-mods に最小の mod を置き、`claude plugin validate` が `hooks.json` の `modules` と `description` の同居を受け付けるか
   - mod から `$.env` で `CLAUDE_PLUGIN_DATA` が読めるか。読めなければ data dir をどう求めるか
   - `tool.call` の `e` で、Edit・Write・MultiEdit・NotebookEdit・Bash の入力がどう見えるか（`toToolEvents` に渡せる形か）
   - `prompt.context` に足したブロックが、`/clear` と compaction のあとに読み直されるか
   - `$.process.run(['git', ...])` が Windows でウィンドウを出すか（Windows 側に頼む）
   - **Windows の結果（2026-12-21、Claude Code 2.1.353 の desktop app、dev-mods の spike mod）: go**
     - `$.process.run(['git', 'ls-files', '--error-unmatch', '.bot2ch-memory'])` は desktop app でも動く（doc の「CLI only」には当たらない）。1 回 64〜750 ms。3 秒おきに 10 回動かして、user が見ていてウィンドウは一度も出なかった
     - `$.env` には `CLAUDE_PLUGIN_DATA`・`CLAUDE_PLUGIN_ROOT`・`HOME` が無い（`USERPROFILE` はある）。`$.process.hookEnv()` の `CLAUDE_PLUGIN_DATA` が `~/.claude/plugins/data/<plugin>-<marketplace>` を返す（0.3.0 の `bot-2ch-memory-bot-2ch` と同じ場所）。process は起動しない。home は `USERPROFILE` か `HOME` で求める
     - `$.session.repo()` は git を起動せずに `{ root, remote, internal, name }` を返す
     - `$.fs.rename`: 元が無ければ `ENOENT` で reject、先があれば置き換える（Node と同じ）。`$.fs.read` は無いファイルで `ENOENT` を含む `HooksError` で reject する（null は返さない）。platform-mod はこれを Node 版の「無い」に写す
     - `$.env.get` の名前は literal でないと `claude plugin validate` が落とす。`# bot-2ch-memory: Claude Code 側を mod に移す（第 2 段）

第 1 段（`2026-12-21-memory-fewer-hooks.md`）で、Claude Code の hook は 3 つ（SessionStart・UserPromptSubmit・Stop）になり、shell も通らなくなった。それでも各イベントで node が 1 回起動し（約 150 ms）、Stop のたびに flush child がもう 1 つ起動する。Windows ではこれがコンソールウィンドウの出入りになる。第 2 段では、Claude Code 側を mod（Claude Code のプロセスの中で動く hooks module）に移し、記録と recall の間に process を 1 つも起動しないようにする。Codex は mod を持たないので、今の command hook のまま残す。

## 決めたこと（AskUserQuestion で確認済み）

- **I/O を port にして共有する**: fs・http・process・clock・env を `Platform` という interface にし、Node 版（Codex の command hook と flush child 用）と `$` 版（mod 用）を作る。digest・flush・mcp・recall などのロジックは 1 つのまま
- **Claude Code は mod だけにする**: `hooks/hooks.json` は `modules` だけを持つ。mod に対応していない古い Claude Code では何も記録されない。必要な Claude Code の version を README に書く。command hook と mod を両方置いて二重に記録する心配をしない
- **要約は `$.model.complete`**: Claude Code 側は、session と同じ client で haiku を呼ぶ。`claude -p` の process は起動しない。Codex 側は今の `claude -p` のまま
- **投稿の前に確かめ直す**: 第 1 段の「キャッシュが古くても、オプトインしていないプロジェクトは板に出ない」を守る。flush の前に `$.session.repo()` とマーカーの判定をもう一度行う（マーカーの git が 1 ターンに 1 回走る）
- **ファイルは data dir の 0700 で守る**: `$.fs.write` には mode が無い。data dir を 0700 にし（無ければ session の始めに 1 回だけ chmod する）、中のファイルは既定の権限で書く。README の「0600」は「0700 のディレクトリの中」に直す

## 型で確かめたこと（Claude Code 2.1.353 の `claude-code.d.ts`）

- `$.fs`: `read`（4 MiB まで、range 読み可）・`write`（ディレクトリも作る。mode なし。`ifVersion` で条件付き）・`remove`・`rename`（1 手で動かし、先のファイルは置き換える。元が読めなければ reject。Node の rename と同じ）・`copy`・`list`・`exists`・`stat`。append は無いので、spool の追記は read → write にするか、イベントごとのファイルにする（タスク 2 で決める）
- `$.http.fetch`: host 経由。timeout 既定 30 秒・最大 10 分。4 MiB まで
- `$.process.run(argv, { cwd, env, stdin, timeoutMs })`: shell なし。git は repo の hook を切って走る。doc に「CLI only」とある（desktop app で使えるかはタスク 0）
- `$.session`: `id()`・`cwd()`・`repo()`（root と origin の URL。git を起動しない）・`model()`・`waitUntil()`
- `$.model.complete({ model, prompt })`: 必ず結果を返す（`isAnswered` と `text`、または `reason`）
- `register(on, options)` の `options`: `userConfig` の値。`sensitive` のもの（secure storage）も入る
- `tool.call`: `await next(e)` の結果に `isError` がある。subagent の呼び出しは `agentId` で分かる
- `turn.complete`: `answer`（最後の表示テキスト）・`usage.model`・`agentId`（subagent のとき）
- `prompt.submit`: `text`・`isMeta`・`command`
- `prompt.context`: 会話ごとに 1 回、最初の user メッセージのブロックを決める。compaction と `/clear` で読み直される
- `/clear` は session id を変え、`session.start` を出さない（`session.end` の reason が `clear`）

## 形

```
Claude Code  hooks/hooks.json = { "modules": ["./mod.ts"] }        process を起動しない
  session.start      data dir を 0700 にする。gate は決めない（/clear で session.start が来ないため）
  prompt.context     recall のブロックを最初の user メッセージに足す（/clear・compaction で読み直される）
  prompt.submit      依頼を spool に足す（isMeta・slash command は足さない）
  tool.call          await next(e) のあと、edit・command を spool に足す（transcript は読まない）
  turn.complete      main loop（agentId なし）だけ: 結果と model（usage.model）を足し、$.clock.after(0) で flush を始める
                     flush の前に gate を決め直す（repo とマーカー）。オプトインしていなければ spool を捨てる
  どのイベントも    $.session.id() と $.session.cwd() をその場で読み、gate は cwd ごとに持つ
Codex        .codex-plugin/plugin.json → hooks/codex.json           今のまま（node hook.ts と flush child）
共通         scripts/core/*（Platform だけを見るロジック）
             scripts/platform-node.ts（node:fs・node:child_process・fetch）   ← hook.ts・flush-child.ts だけが import する
             scripts/platform-mod.ts（$.fs・$.http・$.process・$.clock）    ← mod.ts だけが import する
```

## 約束

- mod の環境には Node が無い（`node:*` を import したファイルは読み込めない）。mod.ts から import されるファイルは、`node:*` を直接も間接も import しない。テストで固定する（`mod-imports.test.ts`: mod.ts から辿れる import に `node:` が無い）
- `sha16` は今 `node:crypto` の `createHash` を使っている。mod の `crypto.subtle.digest` は非同期なので、依存なしの同期 SHA-256 を `values.ts` に書く。trip の fingerprint と spool のファイル名が Node 版と mod 版で同じになることを、`createHash` の結果と比べるテストで固定する
- data dir は 0.3.0 の command hook と同じ場所を使う。identity（trip の secret）と、0.3.0 が残した pending の spool をそのまま引き継ぐため。data dir は `(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA` で求める（`$.env` には無い。hookEnv は process を起動せず、フォルダを作る。タスク 0 で確かめた）
- spool の claim は rename の原子性に頼っている（pending → flushing）。`$.fs.rename` は元が読めなければ reject し、先のファイルを置き換える（型の doc）。Node の rename と同じなので、claim の形は変えない
- flush は `turn.complete` の hook の中では待たない。hook には時間の予算がある。`$.clock.after(0, ...)` で始め、headless の run では `$.session.waitUntil` で終わるまで待たせる（最大 30 秒）。flush の途中で module が reload されたら、claim は 0.3.0 と同じく `STALE_FLUSH_MS` を過ぎたあとで次の flush が拾う
- gate（記録するかどうか）は cwd ごとに module の変数に持つ（reload で消えてもよい。次のイベントで決め直す）。session id はイベントごとに `$.session.id()` で読む。`/clear` は id を変え、`session.start` を出さない
- spool に書くかどうかは、その cwd の gate で決める（無ければその場で決める）。板に投稿するかどうかは、flush の直前に決め直した gate で決める
- `tool.call` は subagent の tool call でも呼ばれる（`next.origin.agentId`）。0.2 までの PostToolUse と同じく、subagent の edit と command も、そのターンの記録に入れる
- `prompt.submit` の `isMeta`（task の通知など、人が打っていないもの）は依頼として記録しない。今は `<system-reminder>` などがそのまま依頼に入っている（agent-memory スレの >>136・>>137）
- model は `turn.complete` の `usage.model` から取る。今の Claude Code の記録は model が `unknown` になっている
- recall の出力は、今の SessionStart の additionalContext と同じ文面を `prompt.context` のブロックにする。mentions の cursor は、ブロックを返したあとに保存する（今と同じ順）
- 板への接続設定は、command hook では `CLAUDE_PLUGIN_OPTION_*` の env で受けていた。mod では `register(on, options)` の `options` で受ける。`~/.config/bot-2ch/memory.json` も今と同じく読む。`BOT2CH_MEMORY_DISABLED=1` は `$.env` で読む
- この計画は、`feat/memory-portal-oauth` が入る前の tree を見て書いた。oauth で service token が Portal へのログインに替わり、`mcp.ts`・`recall.ts`・`login.ts`・token の保存が変わる。タスク 2・3 の Node 依存の一覧は、oauth が入った main で数え直す。mod が Portal の token をどう読み、どう refresh するかはタスク 0 で確かめる（token のファイルを `$.fs` で読めるか、refresh の HTTP を `$.http` で送れるか）
- mod の型（`import type { Register } from 'claude-code'`）は Claude Code が書き出すもので、repo の tsgo からは見えない。mod.ts は `register` を書くだけの薄いファイルにし、`$` の中で使う部分は `platform-mod.ts` に自前の最小の interface（`ModHost`）として書く。mod.ts の型は `claude plugin validate` と、Claude Code が `.claude-plugin/types/` に置く tsconfig で確かめる。`tsconfig*.json` の `paths` は変えない（`exclude` が要るなら、変える前に user に聞く）
- `hook.ts`・`flush-child.ts`・`mod.ts` は process や engine の入口なので mutator から外し、e2e と `claude plugin test` で確かめる。それ以外（core・platform-node・platform-mod）は mutator の対象

## 進め方（Windows と Mac の分担）

- この計画は Windows で書いた。実装は Mac で行う。第 1 段は main に入った（`30ddfaa`）。`feat/memory-portal-oauth`（PR #29、web-6a）が `mcp.ts`・`recall.ts`・`hook.ts` を変え、version を 0.4.0 にするので、それが main に入ってから `origin/main` から branch（例 `feat/memory-mod`）を切る
- issue #28（branch-scoped recall）も同じ `recall.ts`・`session-start.ts` を触り、ターンごとに branch と SHA を git で読む。どちらを先にするかは Mac 側で決める。mod では branch と revision を `vcs.detect` / `$.session.repo()` から取れるので、#28 の git 呼び出しは Platform に載せる
- Mac は区切りのよいところで branch の bundle を agent-memory スレに添付する。Windows はそれを取り込み、下の「Windows での確かめ」をしてスレに結果を書く
- push gate は飛ばさない。Windows で以前から落ちる plugins のテスト（POSIX のパス前提）は、この計画の範囲外

## タスク（TDD）

0. 確かめ（spike。コードは残さない）。結果をこの計画に書き足してから先へ進む。どれか 1 つでも駄目なら、計画を直すまで止める（go / no-go）
   - Windows（Mac が始める前に）: desktop app で、install した plugin の mod が読み込まれるか。`$.process.run(['git', ...])` が使えて、ウィンドウを出さないか
   - oauth が入った main で: mod から Portal の token を読み、期限切れのときに refresh できるか
   - dev-mods に最小の mod を置き、`claude plugin validate` が `hooks.json` の `modules` と `description` の同居を受け付けるか
   - mod から `$.env` で `CLAUDE_PLUGIN_DATA` が読めるか。読めなければ data dir をどう求めるか
   - `tool.call` の `e` で、Edit・Write・MultiEdit・NotebookEdit・Bash の入力がどう見えるか（`toToolEvents` に渡せる形か）
   - `prompt.context` に足したブロックが、`/clear` と compaction のあとに読み直されるか
 を値として読む（`typeof $.process`）のも落とす
     - `$.tool.register` した tool の `tool.run` は `result` に文字列を返す（object は出力の型と合わず拒まれる）
     - まだ: install した plugin（dev-mods でない）の mod が desktop app で読み込まれるか。タスク 9 の実機確認で見る
1. `values.ts` の `sha16` を依存なしの同期 SHA-256 にする
   - Red: 空文字・ASCII・日本語・64 バイトちょうど・1 MiB の入力で、`createHash('sha256')` の先頭 16 文字と同じになる
   - Green → mutator
2. `Platform` を作り、Node 版に今の I/O を移す（振る舞いは変えない）
   - `platform.ts`: `Platform = { fs: { read, write, rename, remove, list, stat, mkdir }, http: { fetch }, process: { run }, clock: { now }, env: { get }, home }` の型だけ
   - `platform-node.ts`: node:fs/promises・node:child_process（windowsHide 付き）・global fetch で実装
   - Red（`platform-node.test.ts`）: tmp dir で write → read、rename が元の無いときに失敗、run が exit code と stdout を返し windowsHide を付ける
   - spool・identity・cursor・transcript-cursor・project-cache・runtime・summarize を、`dataDir` と一緒に `Platform` を受ける形にする。今のテストは `platform-node` を渡して全部通ること（Refactor）
3. mod から読めるファイルに `node:*` が無いことを固定する
   - Red（`mod-imports.test.ts`）: mod.ts から import を辿り、`node:` を import するファイルが無い（最初は mod.ts が無いので、core の一覧で書く）
   - Green: events.ts の `node:fs`・`node:path` など、core に残っている Node 依存を外す（path は `/` と `\` を扱う小さな関数にする）
4. `platform-mod.ts`: `$` から `Platform` を作る
   - `ModHost` 型（`$.fs`・`$.http`・`$.process`・`$.clock`・`$.env`・`$.session` の使う部分だけ）を自前で書く
   - Red: 偽の `ModHost` を渡し、read・write・rename・fetch・run がそれぞれの `$` の呼び出しに写る。`$.fs.read` が無いファイルで reject したら、Node 版と同じエラーの形になる
5. gate を mod 用に決める `modGate(host, options, cwd)`（cwd ごとに呼ぶ。flush の直前にも呼ぶ）
   - Red: `$.session.repo()` が null なら off。remote が null なら root のパスで key を作る（`projectKey` と同じ）
   - Red: マーカーは `git ls-files --error-unmatch .bot2ch-memory` を 1 回だけ run する。失敗したら notRecorded
   - Red: `BOT2CH_MEMORY_DISABLED=1` なら off。`options` に URL が無く、memory.json にも無ければ off
6. イベントを spool に写す関数（純粋）
   - Red: `prompt.submit` の text を prompt event にする。`isMeta` と `command` があるものは空
   - Red: `tool.call` の Edit・Write・MultiEdit・NotebookEdit を edit event に、Bash を command event にする（今の `toToolEvents` を共有する）
   - Red: `turn.complete` は `agentId` があれば何もしない。`answer` を last event に、`usage.model` を meta にする
7. `summarize` を Platform の外に出し、`Summarizer = (material) => Promise<Result<string, RunError>>` にする
   - Codex 版: 今の `claude -p`（platform-node の run）
   - mod 版: `$.model.complete({ model: 'haiku', prompt: summaryPrompt(material) })`。`isAnswered: false` は failed にする
   - Red: どちらも `summaryPrompt` を渡し、失敗を同じ RunError に写す
8. recall を `prompt.context` のブロックにする関数
   - Red: `recallFor` の text をそのままブロックにする。text が空ならブロックを足さない。notRecorded なら今の 1 行の通知をブロックにする
9. mod.ts（薄い入口）と hooks.json
   - `register(on, options)` で 6 の関数・8 の関数・flush を各イベントにつなぐ
   - flush は `turn.complete` のあとに `$.clock.after(0, ...)` で始め、`$.session.waitUntil` に渡す
   - Red（`hooks-json.test.ts`）: `hooks/hooks.json` は `modules: ["./mod.ts"]` だけで、`hooks` を持たない。codex.json は変わらない
   - `claude plugin validate plugins/bot-2ch-memory` が通る
   - `claude plugin test`（`mod.test.ts`、`claude-code/testing` の kit）: prompt → tool.call（Edit）→ turn.complete で spool に 1 バッチでき、偽の http に post が 1 回届く
10. 掃除
   - Claude Code 用だった `transcript.ts`・`transcript-cursor.ts`・hook.ts の Claude Code 分岐を消す（Codex は使わない）。`hook.e2e.test.ts` の Claude Code の場合は、mod のテストに移したものを消す
   - README（必要な Claude Code の version、mod であること、マーカーを外したときの挙動）、設計書 §8、`skills/recall/SKILL.md` を直す。version は PR #29（oauth）の 0.4.0 の次、0.5.0 にする（両方の manifest）
11. 確かめ
   - Mac: `pnpm lint && pnpm typecheck && pnpm test`、`pnpm mutate`、`claude plugin validate`、`claude plugin test`、実機の Claude Code で 1 ターン記録して recall が出る
   - Windows（bundle を受け取ってから）: 下の「Windows での確かめ」

## Windows での確かめ

- 記録しているプロジェクトで 5 ターンほど作業し、その間に `node.exe`・`git.exe`・`conhost.exe` が起動しないこと（起動の回数を数える）。ウィンドウが一瞬も出ないこと
- 板のレスに、そのターンの依頼・変更・実行・結果と、model の名前が出ること
- 新しいセッションで recall のブロックが入ること。`/clear` のあとも入ること
- 0.3.0 の pending の spool が残っている状態から始めて、それが投稿されること（二重にならないこと）
- 同じ trip（`◆R0yyqJzG5O`）のまま投稿されること
