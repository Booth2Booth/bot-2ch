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
     - `$.env.get` の名前は literal でないと `claude plugin validate` が落とす。…（ここから先の数語は ef8ff38 で失われた）を値として読む（`typeof $.process`）のも落とす
     - `$.tool.register` した tool の `tool.run` は `result` に文字列を返す（object は出力の型と合わず拒まれる）
     - まだ: install した plugin（dev-mods でない）の mod が desktop app で読み込まれるか。タスク 9 の実機確認で見る
   - **Mac の結果（2026-12-21、Claude Code 2.1.325 の CLI、scratchpad に置いた spike。dev-mods と user の設定には何も入れていない）**
     - `claude plugin validate`: `hooks.json` に `description` と `modules` を並べても通る（exit 0。hooks の一覧に `./mod.ts` の `turn.complete` が出る）: **go**
     - 2.1.325 は mod（`modules`）を読み込む。ただし型（`claude-code.d.ts`）に `$.fs.rename`・`$.fs.remove`・`$.process.hookEnv`・`$.session.waitUntil` が無い。spike で呼ぶと validate が TS2339 を出し、`--strict` で exit 1。ある: `$.fs.read/write/list/exists/stat`（`stat` は `{ resolve: true }` で `realPath`）・`$.process.run/spawn`・`$.session.id/cwd/root/repo/model`・`$.env.get/set`・`$.clock.now/sleep/after/every`・`$.http.fetch`・`$.model.complete`・`$.tool.register`。型だけの確かめで、実機では動かしていない
     - したがって Mac の 2.1.325 では、タスク 4 以降の mod（claim の rename・data dir の hookEnv・flush の waitUntil）が動かない。タスク 1〜3（Node 側の port と依存外し）は進められる。タスク 9・11 を Mac で確かめる前に Claude Code を上げる（user が行う）。README の必要な version は 2.1.353 以上（それより前で足りるかは確かめていない）
     - **追記（同じ日、Mac の Claude Code を 2.1.353 に上げたあと）**: 同じ spike で `$.fs.rename`・`$.fs.remove`・`$.process.hookEnv`・`$.session.waitUntil` は validate を通る（TS2339 が出ない）。`description` と `modules` の同居も通る（exit 0）。上の 2.1.325 の結果は履歴として残す。Mac でもタスク 9・11 を確かめられる。README の必要な version は 2.1.353 以上のまま
     - 2.1.353 の `HttpInit` は `redirect` と `timeoutMs` を受ける（validate が excess property を出さない）。`signal` は無い（TS2353）。`redirect: 'manual'` が実際に守られるかは、307 を返す token endpoint で確かめる（タスク 4 の前、Mac でも Windows でもよい）
     - **Windows の結果（2.1.353、board >>259）: go**。`$.http.fetch` は既定では 307 / 308 を辿り（5 回まで）、POST の body も送り直す。`redirect: 'manual'` を付けると 3xx をそのまま返し（status 307 / 308、ok false、`location` あり、text は空）、先には何も送らない。mod は Portal の refresh を送ってよい。platform-mod は Platform の `redirect: 'manual'` を必ず `$.http.fetch` に渡す（「ログインし直して」に切り替える分岐は作らない）
     - mod の環境の global: `crypto.randomUUID`・`crypto.getRandomValues`・`crypto.subtle`・`AbortSignal.timeout`・`TextEncoder`・`TextDecoder`・`URL`・`URLSearchParams`・`atob`・`btoa` はある。`fetch`・`Response`・`Headers`・`Buffer`・`process` は無い
   - **oauth が入った main で（Mac、コードを読んで）: 条件付きの go**
     - token のファイルは `~/.config/bot-2ch/auth/portal.json`（`authFileOf(home)`）。data dir の外にあるが、`$.fs.read` は絶対パスを読めるので読める。home は `HOME ?? USERPROFILE`
     - refresh は `POST tokenEndpoint`（form）なので `$.http.fetch` で送れる。ただし 2.1.325 の `HttpInit` は `{ method, headers, body, auth, socketPath }` だけで、`signal` も `redirect` も無い。今のコードは `redirect: 'manual'` で、307 / 308 が refresh token を Location へ送り直さないようにしている。`$.http.fetch` が redirect を辿るかは型から分からない（socketPath の doc に「redirects stay on it」とあり、辿るように読める）。Windows の 2.1.353 で、307 を返す token endpoint に refresh を送って確かめる（タスク 4 の前）。辿るなら、mod では Portal の refresh を送らず「ログインし直して」にするか、redirect を断る方法を探す
     - mod の環境に `fetch` も `Response` も無いので、Portal の経路の `fetchFn: typeof fetch` は port の型（`Response` の構造の部分集合: `status`・`headers.get`・`text()`）にする（タスク 2）
     - mod の経路から `node:*` に届くもの（直接と間接）: `oauth-store.ts`（`node:crypto` randomUUID・`node:fs/promises` chmod/mkdir/readFile/rename/unlink/writeFile・`node:path`）→ `runtime.ts`（`node:fs/promises`・`node:path`）→ `project.ts`（`node:child_process`・`node:fs/promises`・`node:path`、`process.env`）・`project-cache.ts`。`access-token.ts` → `oauth-flow.ts`（`node:crypto` createHash・randomBytes。PKCE 用で refresh には要らない）。`portal-session.ts`（`node:crypto`・`node:fs/promises`・`node:path`）。`mcp.ts` はこれらを import する。`values.ts`（`node:crypto`。タスク 1）
     - token の保存（`savePortalAuth`）は chmod・mode 0600・temp + rename を使う。場所は data dir ではないので、「data dir を 0700」の決めごとでは守れない。login（Node）が `~/.config/bot-2ch/auth` を 0700 で作るので、mod が refresh で書き直すファイルはその中に入る。mod では mode を付けずに書く（中身は 0700 のディレクトリが守る）
1. `values.ts` の `sha16` を依存なしの同期 SHA-256 にする
   - Red: 空文字・ASCII・日本語・64 バイトちょうど・1 MiB の入力で、`createHash('sha256')` の先頭 16 文字と同じになる
   - Green → mutator
2. `Platform` を作り、Node 版に今の I/O を移す（振る舞いは変えない）
   - `platform.ts`: `Platform = { fs: { read, write, rename, remove, list, stat, mkdir }, http: { fetch }, process: { run }, clock: { now }, env: { get }, home }` の型だけ
   - `platform-node.ts`: node:fs/promises・node:child_process（windowsHide 付き）・global fetch で実装
   - Red（`platform-node.test.ts`）: tmp dir で write → read、rename が元の無いときに失敗、run が exit code と stdout を返し windowsHide を付ける
   - spool・identity・cursor・transcript-cursor・project-cache・runtime・summarize を、`dataDir` と一緒に `Platform` を受ける形にする。今のテストは `platform-node` を渡して全部通ること（Refactor）
   - **やったこと（Mac、2026-12-21）**: 上の 7 つに加えて、`runtime` が import する `project`、mod が Portal の token を読む経路の `oauth-store`・`access-token`・`portal-session`・`mcp`・`oauth-flow`・`login-command`、`spool` が持つ `ThreadCache`（`thread`・`session-start`・`flush`）も移した。関数は使う部分だけを受ける（`fs: PlatformFS`、`project` は `ProjectIO = { run, fs, now }`）
   - **計画の一覧から変えたこと**: spool の形を変えずに 0.3.0 の pending をそのまま引き継ぐため、`PlatformFS` を `read`（bytes）・`write`・`append`・`rename`・`remove`・`removeTree`・`list`・`stat`（size と mtime）・`mkdir`・`makeTempDir`・`chmod`・`truncate`・`setMtime` にした（`write`・`append`・`mkdir` は mode を受ける）。spool は append（追記）・truncate（claim のあとに書かれた行を外す）・setMtime（claim の時刻。`STALE_FLUSH_MS` の基準）と byte の長さに頼っている
   - **タスク 4（platform-mod）が負うこと**: `$.fs` に無いものを写す。append は path ごとに直列にした read → write、truncate は read → 先頭だけ write、setMtime は同じ中身の write（mtime が今になる。claim の直後に呼ぶので、時刻は claim の時刻と同じ）、mode と chmod は何もしない（data dir の 0700 で守る）、makeTempDir は mod では使わない（要約は `$.model`）。byte の長さは UTF-8 で数える。`$.fs.read` の 4 MiB の上限を超える spool は読めないので、そのときの扱いをタスク 4 で決める。`$.fs.read` の reject は `HooksError: …failed: ENOENT` の文面から `code: 'ENOENT'` に写す
   - `ThreadCache` は非同期にした（`get`・`set`・`delete` が Promise）。mod には同期の fs が無い
   - http は `HttpFetch = (url, HttpRequest) => Promise<HttpReply>`（`Response` の構造の部分集合: `status`・`ok`・`headers.get`・`text()`。`redirect` は常に `'manual'`）。global fetch はそのまま渡せる。process は `RunProcess = (argv, { cwd, timeoutMS, stdin?, env?, withoutEnv? }) => Result<{ exitCode, stdout }, RunError>`（どの exit code も答え。`timeout` は deadline で kill されたとき、`failed` は起動できない・signal で死んだ・出力の上限を超えたとき）。`createCommandRunner` は `platform-node.ts` の `createNodeProcess` になった
   - summarize は親の env を `process.env` から読まず、引数で受ける（flush child が `process.env` を渡す）
3. mod から読めるファイルに `node:*` が無いことを固定する
   - Red（`mod-imports.test.ts`）: mod.ts から import を辿り、`node:` を import するファイルが無い（最初は mod.ts が無いので、core の一覧で書く）
   - Green: events.ts の `node:fs`・`node:path` など、core に残っている Node 依存を外す（path は `/` と `\` を扱う小さな関数にする）
   - **やったこと（Mac、2026-12-21）**: core は `mod-imports.test.ts` の `CORE` に並べた 28 ファイル（transcript・transcript-cursor・hook・flush-child・flush-spawn・login 系・oauth-callback・open-browser・platform-node は外）。テストは import を辿り、(1) core の外に届かない、(2) `node:*` も package も import しない、(3) `process.`・`Buffer`・`require(`・`__dirname` を使わない、を確かめる。`import type` だけの宣言は辿らない
   - path は `path.ts`（`joinPath`・`baseName`・`dirName`・`isAbsolutePath`・`within`）。`/` と `\` を読み、`/` で書く。`within` は `.`・`..` を畳み、drive letter の大小を揃える。板に出す edit の相対パスは、Windows でも `src/wired.ts` のように `/` になる（Windows で落ちていた events・hook.e2e のテストもこれで通るはず）
   - **追記（Windows の結果、board >>276）**: Windows では `git rev-parse --show-toplevel` がディスク上の綴り（`C:/Users/…/ghq/…`）を返し、model が書く edit のパスは `C:\users\…\GHQ\…` のように大小が違うことがある。`within` は base が drive letter で始まるとき、すべての segment を大小を区別せずに比べる（POSIX のパスは区別したまま。`/C:/…` のような POSIX のフォルダも区別する）。Windows の `realpathSync`（native でない方）は与えた綴りを返すので、これには頼らない
   - `randomUUID` は global の `crypto.randomUUID()`、`randomBytes` は `values.ts` の `randomToken`（`crypto.getRandomValues` + `base64url`。`btoa` を使う）、PKCE の challenge は `base64url(sha256(verifier))`。これで `oauth-flow` を login と refresh に分けなくても core に入る
   - `displayPath` の symlink の解決（`realpathSync`）は `Place.realPath` で受ける。Node 版は `platform-node.ts` の `nodeRealPath`。mod には同期の realpath が無いので、タスク 6 で `$.fs.stat(path, { resolve: true })` の `realPath` を先に引いてから渡す
4. `platform-mod.ts`: `$` から `Platform` を作る
   - `ModHost` 型（`$.fs`・`$.http`・`$.process`・`$.clock`・`$.env`・`$.session` の使う部分だけ）を自前で書く
   - Red: 偽の `ModHost` を渡し、read・write・rename・fetch・run がそれぞれの `$` の呼び出しに写る。`$.fs.read` が無いファイルで reject したら、Node 版と同じエラーの形になる
   - **やったこと（Mac、2026-12-21）**: `platform-mod.ts` の `createModPlatform(host)` と `modDataDir(host)`（`hookEnv().CLAUDE_PLUGIN_DATA`、無ければ null）。`ModHost` は自前の型で、scratchpad の spike mod から `createModPlatform($)` を呼び、2.1.353 の `claude plugin validate` が型と `$` の使い方を通すことを確かめた
   - **validate の約束（タスク 9 も守る）**: `$` は呼ぶ場所で `$.noun.method(...)` と書く。noun を値として渡さない（`host.env` を渡すと落ちる）。import の先では、`$` は function 宣言の中にだけ辿られる（arrow の const に渡すと落ちる）。そのため platform-mod の `$` を受ける関数だけは function 宣言にし、`oxlint-disable-next-line func-style` に理由を書いた。`$.env.get` は名前ごとに literal で 1 回ずつ呼ぶ（`readModEnv`。名前は `MOD_ENV_NAMES`。validate の「env reads」に出る）。validate は plugin.json の `network.hosts` も求める（タスク 9）
   - 写し方: env は作るときに 1 回読む（core は同期で読む）。home は `HOME`、無ければ `USERPROFILE`。clock は `Date.now`。read は `{ as: 'bytes' }`。reject の文面に errno（`ENOENT` など）があれば `code` にする。errno の無い reject は stat で大きさを見て、4 MiB を超えていれば `EFBIG`。write・append・truncate・setMtime は UTF-8 の text で書く（spool も cache もすべて text）。append は path ごとに順番に read → write（前の append が失敗しても次は進む）。setMtime は同じ中身を書き直す（mtime は今になる。claim の直後に呼ぶので claim の時刻になる）。mkdir と chmod は何もしない（`$.fs.write` がディレクトリを作る。中身は data dir の 0700 が守る）。makeTempDir と removeTree は `ENOTSUP`（Codex の要約だけが使う）。http は signal と答えを競わせる（`$.http.fetch` に signal は無い）。process は `$.process.run(argv, { cwd, timeoutMs, stdin, env })`。reject の文面が timed out なら timeout、それ以外は failed。`withoutEnv` は写せない（`$.process.run` の env は host の env に足すだけ）
   - **private なファイルの守り（security review の指摘、2026-12-21）**: 「data dir の 0700 が守る」を前提にせず、確かめてから書く。Node が 0600 で書くもの（mode の group・other が 0 の write・append。identity・Portal の login・spool・cache）と、spool を書き直す truncate・setMtime は、親ディレクトリが owner だけのものと分かったときだけ書く。分からなければ書かずに `code: 'EINSECURE'` で reject する（呼ぶ側は今の失敗の扱いで落ちる。Portal の refresh は新しい token を保存できず、次の refresh で「ログインし直して」になる）。`$.fs.write` はディレクトリを作るので、無いディレクトリも unknown として拒む（mod は auth dir を作らない。作るのは Node の login で、0700 で作る）
     - 判定は `dirPrivacy(host, dir)`: `$.fs.stat(dir).mode` の `& 0o077` が 0 なら private、0 でなければ open、mode が無い・stat が失敗すれば unknown。Windows のパス（`C:\` で始まる）は private とする（Windows では POSIX の mode は効かず、ファイルは親の ACL を継ぐ。Node 版と同じ守りで、悪くはならない）
     - **2.1.353 の `$.fs.stat` は mode を返さない**（validate の TS2339 で確かめた。`$.fs.chmod` も `write` の mode も無い）。このままでは Mac・Linux の mod は private なファイルを何も書けない。タスク 5 の gate は session の始めに data dir を `dirPrivacy` で見て、private でなければ記録しない（理由を付けて off）。mode を知る別の方法（`$.process.run(['stat', ...])` を session の始めに 1 回など）を入れるかは、タスク 5 の前に決める
   - **決めたこと（user、2026-12-21）: chmod で private にする**。2.1.353 の `$` は mode を教えず chmod も無いので、Windows 以外では `$.process.run(['chmod', '700', dir])` を platform（module の instance）ごと・ディレクトリごとに 1 回だけ走らせ、exit 0 なら private とする（`ModPlatform.privateDir`）。失敗したら private なファイルは書かない（`EINSECURE`）。無いディレクトリは chmod が失敗するので、mod が作ることはない。stat の mode は読まない。gate（タスク 5）は session の始めに（`/clear` で session.start が来なければ最初の private な書き込みの前に）data dir を `privateDir` で見る。private でなければ何も記録せず、last-flush の reason は `insecure-dir`。auth dir は在るときだけ chmod する（作らない）
   - **4 MiB を超えるファイル**: 2.1.353 の `$.fs.read` は `{ as: 'bytes', offset, length }` の範囲読みを受ける（validate で確かめた）。errno の無い reject を受けたら stat で大きさを見て、4 MiB を超えていれば 4 MiB ずつ読んでつなぐ。64 MiB（`MAX_RANGED_BYTES`。transcript を 1 回の Stop で読む上限と同じ）を超えるものは `EFBIG`
   - Windows で見つかった claim の競合（同時の 2 つの claim が同じ batch を取る。main にもある）は別の issue。この branch では直さない。claim は `spool.ts` の 1 か所で Platform の上にあるので、直すときはそこだけを変える
5. gate を mod 用に決める `modGate(host, options, cwd)`（cwd ごとに呼ぶ。flush の直前にも呼ぶ）
   - Red: `$.session.repo()` が null なら off。remote が null なら root のパスで key を作る（`projectKey` と同じ）
   - Red: マーカーは `git ls-files --error-unmatch .bot2ch-memory` を 1 回だけ run する。失敗したら notRecorded
   - Red: `BOT2CH_MEMORY_DISABLED=1` なら off。`options` に URL が無く、memory.json にも無ければ off
   - **やったこと（Mac、2026-12-21）**: `mod-gate.ts` の `modGate(host, platform, options, gateOptions?)`。2.1.353 の validate で、spike の mod から `e.isMeta`・`e.command`・`e.tool`（`e.tool === 'Edit'` で `e.file_path` に絞れる。tool の引数は `e` に平らに並ぶ）・`e.agentId`・`await next(e)` の `isError`・`e.answer`・`e.usage?.model`・`$.session.repo()`・`$.fs.stat(p, { resolve: true }).realPath`・`$.model.complete({ …, timeoutMs })` が型を通ることを確かめた
     - 順番: config（`options` を `CLAUDE_PLUGIN_OPTION_<KEY の大文字>` の env に写して `resolveConfig` に渡す。決まった名前の一覧にしないので、0.3.0 の `client_id` が残っていれば `legacyTokenNotice` も出る）→ `$.session.repo()`（null なら off）→ key（`projectKey(remote, root)`）→ opt-in → data dir。data dir（`modDataDir`）が null なら off
     - `$.session.repo()` は session の repository を答え、cwd を受けない。そのため `modGate` は cwd を引数に取らない。cwd ごとに持つのは呼ぶ側（タスク 9）
     - opt-in: include が key に当たれば git を走らせない。当たらなければ `project.ts` の `hasOwnMarker` を使う（Node と同じ）。`.bot2ch-memory` が無ければ git を走らせずに notRecorded（`ls-files --error-unmatch` は追跡していないファイルにも無いファイルにも exit 1 を返すので、存在を先に見ないとどの repo もオプトインになる）。在れば `git ls-files --error-unmatch` を 1 回。exit 1 だけが「追跡していない＝自分の印」、ほかの exit（0・128）は notRecorded
     - **計画から変えたこと: git が走らない・時間切れのときは notRecorded ではなく unknown**。main の #38 が flush の gate に unknown を足した（git の失敗で spool を捨てず、次の Stop に回す）。flush の直前の gate が notRecorded なら spool を捨てるので、git が遅いだけでターンの記録が消える。git の deadline は `BOT2CH_MEMORY_GIT_TIMEOUT_MS`、無ければ `gateOptions.gitTimeoutMS`、それも無ければ 1.5 秒（flush の直前は `FLUSH_GIT_TIMEOUT_MS` を渡す、タスク 9）
     - private: recorded になるときだけ data dir を `privateDir` で見る（記録しないプロジェクトでは chmod を走らせない）。private でなければ `Gate` の新しい variant `{ kind: 'insecureDir', dir }`。last-flush の outcome は `insecure-dir`。auth dir（`~/.config/bot-2ch/auth`）は `fs.stat` で在るときだけ `privateDir` に通す（答えは見ない。refresh の書き込みが `EINSECURE` で落ちるだけ）。`privateDir` は platform ごとに覚えるので、2 回目からは process を起動しない
     - **security review の指摘（2026-12-21）で直したこと**
       - 継いだ `GIT_DIR` などで git が別の repository を答えると、オプトインしていないプロジェクトが記録されうる。Node は `withoutEnv` で外すが、`$.process.run` の env は host の env に足すだけで外せない。そこで `GIT_DIR`・`GIT_WORK_TREE`・`GIT_INDEX_FILE`・`GIT_COMMON_DIR`・`GIT_OBJECT_DIRECTORY` を `MOD_ENV_NAMES`（literal の `$.env.get`）に足し、platform-mod の run は `withoutEnv` の名前が host で 1 つでも set されている（または env の表に無くて読めない）なら、起動せずに `failed` を返す。gate はそれを unknown にする（何も記録しない。flush は spool を残す）
       - **続く指摘**: `:(icase)` の pathspec magic は、継いだ `GIT_LITERAL_PATHSPECS=1` で文字どおりの名前に読まれ、一致せずに exit 1（追跡していない）になる（fail-open）。magic をやめて global の `--icase-pathspecs` にした（literal の設定が届いても git が「合わない」と exit 128 を返し、opt-in にならない）。さらに `GIT_LITERAL_PATHSPECS`・`GIT_GLOB_PATHSPECS`・`GIT_NOGLOB_PATHSPECS`・`GIT_ICASE_PATHSPECS` を Node の `REPOSITORY_ENV`（外す）と mod の `MOD_ENV_NAMES`（set なら git を起動せず unknown）に足した
       - 大小を区別しないディスク（macOS・Windows）では、コミットされた `.Bot2ch-Memory` が stat で `.bot2ch-memory` として見つかり、`ls-files --error-unmatch .bot2ch-memory` は大小が違うので exit 1（追跡していない）を返していた。clone しただけで記録が始まる。Node の gate（main にある）も同じ。目印は root の一覧にちょうど `.bot2ch-memory` の名前で在るときだけ数え、git は `git --icase-pathspecs ls-files --error-unmatch -- .bot2ch-memory` で大小の違う追跡も「追跡している」とみなす。大小を区別する Linux で、追跡された `.Bot2ch-Memory` の横に自分の `.bot2ch-memory` を置いた場合も数えない（安全側）
     - 目印を root の一覧で見るので、mod では `$.fs.list(root)` が答えを決める。型の doc（2.1.325 の d.ts）では `{ name, kind, size, mtimeMs, isLink }` を entry ごとに返し、dotfile を外すとも件数に上限があるとも書いていない。`name` が basename だけかは doc の例（`$.fs.list("logs")`）からしか読めないので、タスク 9 の実機で `.bot2ch-memory` が opt-in になることを確かめる（だめなら fail-closed で記録されないだけ）
     - `$.session.repo()` の doc は「session が走る git repository を、呼ぶたびに working copy から読む」。`$.session.root()` の doc には「session 中の shell の `cd` では動かない」とある。worktree に入った session（EnterWorktree）で repo() が追うかは doc から分からない。**タスク 9 の実機で確かめる**（追わなければ、worktree で作業しても main checkout のマーカーで決まる）
     - **タスク 9 へ**: insecure-dir の last-flush.json は、その data dir に 0600 で書くので `EINSECURE` で書けない。mod では別の形（`$.ui.status` など）で知らせるか、last-flush.json を private でないファイルとして書くかを決める。`hook.ts` の sessionStart は insecureDir を off と同じに扱う（Node は作らない）
6. イベントを spool に写す関数（純粋）
   - Red: `prompt.submit` の text を prompt event にする。`isMeta` と `command` があるものは空
   - Red: `tool.call` の Edit・Write・MultiEdit・NotebookEdit を edit event に、Bash を command event にする（今の `toToolEvents` を共有する）
   - Red: `turn.complete` は `agentId` があれば何もしない。`answer` を last event に、`usage.model` を meta にする
   - **やったこと（Mac、2026-12-21）**: `mod-events.ts`（純粋）。`events.ts` から `toolEventsFor`・`editedPathOf`・`FILE_EDIT_TOOLS`・`promptEventOf`・`lastEventOf` を出し、Node の hook と同じ切り詰め（500・200・1500 文字）・redact・`~` を共有する
     - `promptEventsOf(e, place)`: `isMeta` か `command` があれば空。空白だけの prompt も空
     - `toolCallEventsOf(e, place)`: `tool.call` の引数は `e` に平らに並ぶ（`e.file_path`・`e.command`）ので、`toolEventsFor(e.tool, e, place)` にそのまま渡す。Edit・Write・MultiEdit・NotebookEdit は edit、Bash は command、ほかの tool は名前だけの tool event（transcript から読んでいたときと同じ）。`await next(e)` の `isError` は見ない: transcript も失敗した tool_use をそのまま記録していた。subagent の tool call（`agentId` あり）も記録する（約束のとおり）
     - mod には同期の realpath が無いので、`editPathOf(e)` で edit のパスを先に取り、タスク 9 が `$.fs.stat(path, { resolve: true }).realPath` を引いて `placeOf(root, home, { [path]: realPath })` に渡す。パスは `displayPath` が `/` で書く（Windows の大小は `within` が吸収する）
     - `turnRecordOf(e, place)`: `agentId` があれば null（subagent のターンは main のターンの中で終わる）。`answer` を last event に、`usage?.model` を model に（interrupt や API error で usage が無ければ null）。meta 行（`{ sessionID: $.session.id(), agent: 'claude-code', model }`）を書くのはタスク 9
     - **タスク 9 へ**: Node の Stop は checkout（branch・SHA）も git で読んで足していた。mod は `$.session.repo()` か `readCheckout` を Platform の上で呼ぶ（git が 1〜2 回増える）かを決める
7. `summarize` を Platform の外に出し、`Summarizer = (material) => Promise<Result<string, RunError>>` にする
   - Codex 版: 今の `claude -p`（platform-node の run）
   - mod 版: `$.model.complete({ model: 'haiku', prompt: summaryPrompt(material) })`。`isAnswered: false` は failed にする
   - Red: どちらも `summaryPrompt` を渡し、失敗を同じ RunError に写す
   - **やったこと（Mac、2026-12-21）**: `summarize.ts` の `Summarizer` 型と `claudeSummarizer(run, parentEnv, fs)`（Codex。今の `claude -p` を temp dir で）、`mod-summarize.ts` の `modSummarizer(host)`（`$.model.complete`）。`FlushDeps` は `run`・`parentEnv` の代わりに `summarize: Summarizer` を受け、`summarizer: 'claude'` のときだけ呼ぶ。失敗はどれも digest の文面に戻る（今と同じ）
     - 失敗の写し方（両方で同じ文面）: 空・空白だけの答え → `failed 'empty summary'`（mod の `empty-reply` も同じ）、時間切れ → `timeout`（mod の `aborted`。自分の `timeoutMs` で切れたときも session の abort もここ）、`claude` の exit が 0 でない → `failed 'claude exited N'`、temp dir を作れない → `failed 'no temp dir: <errno>'`、mod の `api-error` → `failed 'api-error <status か none> <error の種類>'`、`$.model.complete` の reject → `failed <message>`。答えの本文は message に入れない
     - **計画から変えたこと**: 計画は「`isAnswered: false` は failed」としていたが、`aborted` は `timeout` にした（RunError に timeout の種類があり、Codex の時間切れと同じ扱いになる）
     - scratchpad の spike（core の 38 ファイルを写し、`createModPlatform($)`・`modGate($, platform, options)`・`modSummarizer($)` を呼ぶ）で、2.1.353 の `claude plugin validate` が `$` の型を通すことを確かめた。**タスク 9 へ**: そのとき `oauth-flow.ts` の `URL.parse`（3 か所）が mod の型に無い（TS2339。validate は warning として通すが `--strict` では落ちる。実行時にも無いかもしれない）。`new URL` を try で包むか `URL.canParse` にする
     - **タスク 9 へ（予算）**: 要約 20 秒 + flush の直前の gate の git（`FLUSH_GIT_TIMEOUT_MS` 5 秒）+ MCP の呼び出しごとの 5 秒は、headless の `waitUntil` の 30 秒に収まらない。タスク 9 は flush 全体で 1 つの deadline を持ち、要約・git・呼び出しをその残りで切る
     - **mod の要約の deadline は 20 秒**（`MOD_SUMMARIZE_TIMEOUT_MS`）。`$.model.complete` は既定で時間を切らない。headless の run で `$.session.waitUntil` が flush を待つのは最大 30 秒なので、その中で要約のあとに post する余裕を残す（タスク 9 はこの数を前提にする）。Codex 側は今の 60 秒のまま
8. recall を `prompt.context` のブロックにする関数
   - Red: `recallFor` の text をそのままブロックにする。text が空ならブロックを足さない。notRecorded なら今の 1 行の通知をブロックにする
   - **やったこと（Mac、2026-12-21）**: `recall-context.ts` の `recallContext(blocks, gate, recall)`（`recall` は recorded のときだけ呼ぶ）。ブロックの名前は `bot2chMemory`。core のブロック（`claudeMd`・`currentDate` など）の後ろに足す。compaction・`/clear` で読み直されたときに前の答えのブロックが残っていれば外してから足す（1 つだけになる）。返す `cursor` は、`prompt.context` に答えたあとに保存する（今の「印字のあとに保存」と同じ順。タスク 9）。text が空なら足さず、cursor も保存しない（今の hook も空なら何も書かずに終わる）
     - gate ごと: off・unknown・insecureDir は何も足さない。notRecorded は今の 1 行（`notRecordedNotice`）。recorded は `recallFor` の text（portalDenied などの login の通知・`legacyTokenNotice`・secret の通知は `recallFor` が作るので、mod も同じ文面になる）
     - **deadline を決めた**: mod には SessionStart の 8 秒の hard stop が無い（hook の budget は `$` の呼び出しを数えない）。ただし `prompt.context` は最初の request の前に走るので、遅い板はそのまま最初の返事を遅らせる。そこで `recall-budget.ts` をそのまま使い、`startedAt` を `prompt.context` の hook が始まった時刻にする: 全体で 8 秒（`SESSION_START_STOP_MS`）、呼び出しごとに残りから 0.5 秒引いて最低 1 秒、mentions の 2 ページ目からは残りが 3.5 秒より多いときだけ。今の SessionStart と同じ長さで、遅い板でも最初の返事を 8 秒より長くは止めない
     - **タスク 9 へ**: `loginScript`（通知に出す `node "<path>" login`）は `(await $.process.hookEnv()).CLAUDE_PLUGIN_ROOT` から `scripts/login.ts` を組み立てる（mod に `node:url` は無い）。`viewOf` の git（`readView`）も同じ予算（`gitBudgetOf` に残り時間）で渡す
9. mod.ts（薄い入口）と hooks.json
   - `register(on, options)` で 6 の関数・8 の関数・flush を各イベントにつなぐ
   - flush は `turn.complete` のあとに `$.clock.after(0, ...)` で始め、`$.session.waitUntil` に渡す
   - Red（`hooks-json.test.ts`）: `hooks/hooks.json` は `modules: ["./mod.ts"]` だけで、`hooks` を持たない。codex.json は変わらない
   - `claude plugin validate plugins/bot-2ch-memory` が通る
   - `claude plugin test`（`mod.test.ts`、`claude-code/testing` の kit）: prompt → tool.call（Edit）→ turn.complete で spool に 1 バッチでき、偽の http に post が 1 回届く
   - **やったこと（Mac、2026-12-21）**: `hooks/mod.ts` は `on(...)` をつなぐだけ。決めることはすべて `scripts/mod-memory.ts`（`createModMemory(host, options)`）にあり、どの呼び出しも reject しない（fail-open。hook は必ず `next(e)` に進む）。`hooks/hooks.json` は `{ description, modules: ["./mod.ts"] }` だけ。`claude plugin validate --strict plugins/bot-2ch-memory` は exit 0
     - **validate の約束（追加）**: `$` を module の変数に入れると validate が落とす（「$ itself is assigned」）。`createModMemory($, options)` が返す closure を module の変数（`memory ??= …`）に持つのは通り、kit でも後のイベントと `$.clock.after` の中で動いた。platform（append の直列化と chmod の記憶）は module の instance ごとに 1 つ
     - **network.hosts は書かない**: 2.1.353 の validate は `network.hosts` が無くても `--strict` で通る（「Hosts not read for: modules」は情報だけ）。板と Portal の host は user が設定するもので、公開 repo に書ける値が無い。`"*"` は「host ではない」と warning になる。**実機で見る**: sandbox を有効にした session でも `$.http.fetch` が板に届くか
     - **worktree（Windows の >>304）**: `$.session.repo().root` は worktree の main checkout を答える。gate は `$.vcs.detect({ path: await $.session.root() })` の `root`（worktree 自身）と `remote` で決める（key は Node の `projectKey` と同じ）。`vcs` が `git` でなければ off。`$.fs.list` は dotfile も返し `name` は basename（Windows で確かめた）
     - **Stop の checkout**: `$.vcs.detect({ path: gate.root })` の `branch`（detached は null）と `revision` を使う（`checkoutEventsOf`）。git は起動しない。`vcs` が git でない・`revision` が SHA でなければ checkout を足さない（#60 の digest はそのバッチに checkout を付けない）。継いだ `GIT_DIR` などがあると gate が unknown になり何も記録しないので、clean-env の問題はここでは起きない。**実機で見る**: `revision` が 40 桁の SHA で来るか（7〜40 桁なら受ける）
     - **turn.complete**: main loop（agentId なし）だけ、checkout・last・meta（`usage.model`）を hook の中で await して spool に足し、`$.session.waitUntil` に「`$.clock.after(0)` で flush を始めて scheduler が idle に戻るまで」の promise を渡す。flush の直前に gate を決め直す（`modGate`、git は 5 秒、env の指定も run の残りで切る）。オプトインでなくなっていたら投稿しない。spool は Node と同じく消さない（計画の「spool を捨てる」から変えた。Node の flush child も捨てていない）
     - **flush の scheduler**（`mod-flush.ts`、`specs/memory-mod-flush.qnt`）: `idle → gating → flushing → logging → idle` の DU。flush 中に来た request は queued（最新が勝つ）にして、record のあとに新しい deadline で走らせる。quint で「idle なら最新の request の run が始まっている」が成り立ち、queue しない版では破れることを確かめた
     - **deadline（1 つの予算）**: flush 1 回は gate から `MOD_FLUSH_BUDGET_MS` = 26 秒（`waitUntil` の 30 秒から restore と last-flush の書き込みの分を残す）。gate の git は 5 秒（`FLUSH_GIT_TIMEOUT_MS`）で、`BOT2CH_MEMORY_GIT_TIMEOUT_MS` がそれより長くても run の残り時間で切る（`GateOptions.gitCapMS`）、要約は `min(20 秒, 残り − POST_RESERVE_MS 6 秒)`（0 以下なら呼ばずに timeout → digest の文面）、板の呼び出しは残りを deadline にし、残りが `MIN_CALL_MS` 1 秒より少なければ送らずに network error（`budgetedClient`。batch は restore され次のターンに回る）、新しい batch は 20 秒（`MOD_BATCH_WINDOW_MS`）を過ぎたら始めない（`flushBatches` に `windowMS` を足した。flush child は今の 120 秒）。mod-memory.test.ts で、要約が 20 秒を使い切っても予算の中で post できること、要約が予算を使い切ったら何も送らず batch が pending に戻り last-flush が failed になることを確かめた
     - **insecure-dir の知らせ**: last-flush.json は書けない（`EINSECURE`）ので、`prompt.context` の recall ブロックに 1 行（`insecureDirNotice`）を入れる。会話ごとに 1 回（compaction・`/clear` で読み直されたときも）。`$.ui.status` は使わない（notRecorded の通知と同じ経路にした）
     - `lastFlushOf(end, at, session, writer)`: mod は `'mod'`、flush child は `'flush-child'`
     - `URL.parse` は `parseURL`（`URL.canParse(s) ? new URL(s) : null`）にした。2.1.353 の型に `URL.parse` が無い
     - **`AbortSignal.timeout` が kit に無い**: `claude plugin test` の環境では `AbortSignal.timeout` が undefined で、板の呼び出しが TypeError で落ちた（実機の mod にはある: Windows の probe）。`timeoutSignal(ms)` に替え、無ければ `AbortController` と timer で切る。mod の型には `setTimeout` が無いので `Reflect.get(globalThis, 'setTimeout')` で引く
     - loginScript は `hookEnv().CLAUDE_PLUGIN_ROOT` + `scripts/login.ts`（無ければ `scripts/login.ts`）
     - **型**: repo の tsgo は `claude-code` の型を見られないので、`plugins/types/claude-code.d.ts` に mod.ts が使う部分だけを書いた（`$` は `never`: mod.ts は渡すだけ）。tsconfig は変えていない。本物の型との照合は validate
     - **`claude plugin test`**: kit は folder の下の `*.test.ts` をすべて読み、vitest のテスト（vitest と `node:*` を import する）を読めずに落ちる。そこで kit のテストは `hooks/mod.test.tsx` にし（`.tsx` は repo の vitest・tsgo・mutator の対象外）、`pnpm test:mod`（`scripts/plugin-test.ts`）が vitest のテストを除いた plugin の写しで `claude plugin test` を走らせる。テストは prompt → tool.call（Edit）→ turn.complete で spool に 1 ファイルでき、偽の板に post が 1 回届き、spool が空になることを確かめる。mod.ts の turn.complete か tool.call の配線を外すと落ちる（Red を確かめた）。`$` の呼び出しは `on('fs.read', …)` などで答え、無いファイルは `{ deny }` で reject する。`session.waitUntil` の hook には promise が渡らないので、mock clock を進めて spool が空になるのを待つ
     - mutator: `plugins/*/hooks/mod.ts` を exclude に足した（include にも入っていないが、入口であることを書いておく）
10. 掃除
   - Claude Code 用だった `transcript.ts`・`transcript-cursor.ts`・hook.ts の Claude Code 分岐を消す（Codex は使わない）。`hook.e2e.test.ts` の Claude Code の場合は、mod のテストに移したものを消す
   - README（必要な Claude Code の version、mod であること、マーカーを外したときの挙動）、設計書 §8、`skills/recall/SKILL.md` を直す。version は PR #29（oauth）の 0.4.0 の次、0.5.0 にする（両方の manifest）
   - **やったこと（Mac、2026-12-21）**: `transcript.ts`・`transcript-cursor.ts` とそのテスト、`HookInput.transcript_path`、hook.ts の transcript の分岐を消した（Codex は PostToolUse で tool call を受けるので使っていない）。hook.ts は Codex 専用にし、環境に `PLUGIN_ROOT` が無ければ（Claude Code が command hook として走らせても）何もしない。`hook.fixture.ts` の `baseEnv` は Codex の env（`PLUGIN_ROOT`・`PLUGIN_DATA`）にし、`hook.e2e.test.ts` は Codex として走らせる（footer は `codex`、Portal の場合の edit は PostToolUse。transcript から edit を読む場合は消した）。`mutator.accepted.json` から transcript.ts の 13 件を外した
     - README（必要な version・mod であること・worktree の目印・投稿の直前に確かめ直すこと・`GIT_DIR` などがあると記録しないこと・data dir の 0700 と Windows の ACL・last-flush の writer と insecure-dir）、設計書 §8（8.1・8.2・8.3・8.5）、`skills/recall/SKILL.md`、`bot-2ch` の tour、plugin.json の summarizer の説明を直した。version は 0.5.0（両方の manifest と `CLIENT_VERSION`）。tour の文面を変えたが `bot-2ch` plugin の version は上げていない
11. 確かめ
   - **review で直したこと（2026-12-21）**: (1) mod は hook と flush が同じ process にいるので、`prompt.submit` などの append（read → write）が claim の rename と重なると、rename のあとに古い行を書き戻して同じ行が 2 つの batch に入りえた。`modFS` の rename を、その path に並んだ append のあとに走らせる（`createSerial`）。platform-mod.test.ts で再現してから直した。(2) mod-memory.test.ts の偽の fs を 1 tick 遅らせ、await を外した append が hook の終わりに間に合わないことを捕まえる（等価として accept していた 2 件を外した）。(3) `BOT2CH_MEMORY_GIT_TIMEOUT_MS` が flush の予算を食わないよう、gate の git を run の残り時間で切る
   - **残っていること**: `wasIdle`（`createModFlusher` が transition の外で直前の状態を読む）は state-machines.md の「状態の外から状態を読まない」に当たる。effect を起こすかを遷移で表す（`requested` を受けた busy 状態は fx を変えない）形に直すかは未決。`pnpm test:mod` は `pnpm test` と push gate に入っていない（mutator は uncollectedTest と警告する）
     - **直したこと（2026-12-21）**: `wasIdle` をやめ、busy な状態（gating・flushing・logging）に `work: 'due' | 'running'` を持たせた。新しい phase は due で入り、`fx` は due のときだけ effect を返す（running なら none、idle は `settle`）。ドライバは effect を始めた直後に `started` を dispatch して running にする。flush 中の request は queued を変えるだけで work は running のままなので、effect を 2 度始めない。振る舞いは変わらない（driver のテストがそのまま通る。`started` の dispatch を外すと「flush 中に来た request を後で走らせる」テストが落ちる）。quint の spec にも `running`・`launches` と `start` を足し、`oneEffectPerPhase`（phase ごとに effect は 1 回）を safety に入れた。`modFlushCorrect` の safety は通り、`modFlushDrop` の noLostRequest と witness の neverQueued は今までどおり破れる
     - **gate の答えをターンの中で使い回す（Windows の >>325、2026-12-21）**: マーカーで決まるプロジェクトでは `git ls-files --error-unmatch` が 1 ターンに 3 回（session.start・prompt.context・flush の直前）走っていた。gate の答えは session の root ごとに 1 つを、そのターンの hook（session.start・prompt.context・prompt.submit・tool.call・turn.complete）で使い回し、main loop の turn.complete（`agentId` なし）で捨てる。session.start も捨ててから聞く（新しい session）。subagent の turn.complete では捨てない。`PROJECT_CACHE_MS` は長いターンの上限として残す。flush の直前の確かめ直し（`modGate` を直接呼ぶ）は変えない。これで 1 ターンに 2 回（ターンの最初の 1 回と flush の 1 回）。recall が毎回新しく聞いていた（Node の SessionStart と同じ）のをやめたが、前のターンの終わりで捨てているので、ターンの最初の答えはいつも新しい
     - **last-flush の `accessBlocked` を `notLoggedIn` にした（Windows の >>325、2026-12-21）**: 0.3.0 の設定のまま（service token、`portalURL` なし、ログインなし）だと、直接の client が Access の 401 を受け、last-flush は `unauthorized / accessBlocked` だった。README はそれを「Access のポリシーが拒んでいる」と説明していたが、直接の client は認証を何も送らないので、Access の答えの原因はいつも「Portal にログインしていない（`portal_url` が無い）」。mod と flush child が共有する `flushOutcomeOf`（`last-flush.ts`）で reason を `notLoggedIn` にした。`ToolError` の `accessBlocked` は残す（recall の通知は「portal_url を設定してログイン」と言い分けている）。README の説明も直した
     - **新しいマシンの最初の recall（Windows の >>357、2026-12-21）**: data dir が新しいと `threads.json` が無く、recall は threadID null で何も読まなかった（板にはスレがあるのに）。Node の SessionStart と mod の recall は同じ `recallFor`（`session-start.ts`）なので、そこで直した。cache に無ければ `findThread`（`thread.ts`。flush の `ensureThread` と同じ `list_threads` の問い合わせで、一番新しい Part を答える。板が無い・呼び出しの失敗は null。何も作らない）で探し、open な Part だけを cache する（full な Part は読むだけ。flush は次の Part に進む）。呼び出しは recall の client を通るので、1 回ごとの deadline（`recallTimeoutMS`）の中に収まる。呼び出しは 1 回増える（cache に無いときだけ）。`findThread` は `Result` を返し、板が無いときだけ ok(null)。`list_threads` が unauthorized で断られたら、その reason を recall の通知に入れる（trip が無い新しいマシンでは `list_threads` しか呼ばないので、飲み込むとログインの案内が出ない）
     - **claim の順（>>346 が >>347〜350 より先に出た件）は変えない**: claim は自分の session の spool を先に取り、parked（pending）・crash したもの・idle な session をその後にしている（`spool.ts` の `claim` の doc）。flush は失敗した batch を pending に戻し、`flushBatches` は失敗で止まるので、古い順にすると、ずっと失敗する batch（fatal な tool error など）が 1 つあるだけで、新しいターンが一つも板に出なくなる。「失敗し続ける batch が新しいターンを止めない」を守るため、今の順を残す。板の順はターンの順と違うことがある（各レスの footer の session と commit で並びは読める）
     - **detached HEAD の footer（>>357）**: `formatCheckout` は branch が null のとき `@<sha>` を書いていて、板で空の branch 名に見えた。sha だけ（`197a41e`）にした。`parseCheckout` は sha だけの segment を detached として読み、前の版が書いた `@<sha>` も今までどおり読む（footer の 4 番目より後の segment だけを見るので、model の名前と取り違えない）
     - **push gate に `pnpm test:mod` を足した（2026-12-21）**: `scripts/lib/push-gate.ts` の step `plugin-mod`（`pnpm test:mod`）。`plugins/bot-2ch-memory/` の下か `scripts/plugin-test.ts` が変わったときだけ走る（`pnpm test` には入れない）。`claude` が PATH に無い・古いときは落ちる（fail-closed）。落ちたときの hint に「Claude Code 2.1.353 以上の `claude` が PATH に要る」と出す。CLAUDE.md と coding-rules.md の push gate の説明（「Workers・smoke・browser・quint は該当パスが変わったとき」）にはまだ書いていない
   - **自動の確かめ（Mac、2026-12-21、タスク 11 の自動の部分）**: `pnpm lint && pnpm typecheck && pnpm test`（289 files・8298 tests）、`pnpm exec mutator --since origin/main` は changed code 100%（等価な mutant は理由付きで accept: fail-open で TypeError を `quietly` が飲むので早期 return と同じになるもの、modAppend が同じ path の append を直列にするので await を外しても同じになるもの、never-default）、`claude plugin validate --strict plugins/bot-2ch-memory` は exit 0、`pnpm test:mod`（`claude plugin test`）は 1 pass。実機の確かめは coordinator が行う
   - **実機の確かめで見つけたこと（Mac、2.1.353、2026-12-21）**: 新しい data dir（`spool/` がまだ無い）で 1 ターン走らせると、何も記録されなかった。private な書き込みの守りは書く file の親（`<data>/spool`）を chmod していて、無いディレクトリの chmod は exit 1 になり、append はすべて `EINSECURE` で拒まれた（mod の mkdir は何もしないので `spool/` は最後まで現れない）。偽の host がどのパスの chmod にも exit 0 を返し、偽の fs に空のディレクトリが無かったので、テストでは見えなかった。偽の fs に明示のディレクトリ（data dir を置く）を持たせ、chmod は無いディレクトリで exit 1 にして、kit と mod-memory のテストで再現してから直した
     - **決めたこと（守りの規則）**: private な書き込みは、そのディレクトリが chmod 700 で private と分かったディレクトリそのものか、その中（`within`、`..` を畳んで厳密に下）にあるときだけ通す。それ以外は今までどおりそのディレクトリを chmod し、失敗すれば `EINSECURE`。中の足りないディレクトリ（`spool/`）は `$.fs.write` が既定の mode で作るが、外側の 0700 が他人の通り抜けを止める。答えを探すために親を chmod することはしない（`~/.config/bot-2ch` や home を 0700 にして `auth/` を作ってしまうため）。auth dir は data dir の中に無いので、在るときだけ chmod し、無ければ拒む（作らない）のは変わらない
     - **拒まれた書き込みを last-flush に出す**: 前は `appendEvent`・`appendMeta` の失敗を捨てていたので、last-flush は `empty`（nothing to post）になり原因が隠れた。mod は最後の記録からあとで spool に書けなかった最初の append（`Unspooled`: spool のディレクトリと io の code）を覚え、flush が `posted` か `empty` で終わったときだけ、その記録を `FlushEnd` の `unspooled` にする（`withUnspooled`）。`EINSECURE` なら outcome `insecure-dir`（reason にディレクトリ）、それ以外は `failed`（`spool: io <code>; a turn was not spooled`）。posted の数は残す。flush 自身の失敗（failed・unauthorized・identity・gate）はそちらを先に出す。覚えた append は flush のたびに取り出す（1 回だけ出す）。gate の `insecureDir` の reason にもディレクトリを入れた
     - **受けたこと**: data dir の中の `spool` が data dir の外への symlink なら、今の規則はその先を chmod しない（前は先を chmod していた）。data dir は 0700 なので、そこに symlink を置けるのは本人だけで、守る相手がいない。realPath は引かない
   - **Windows の修正を取り込んだ（`fix/memory-windows`、#55・#59・#67、2026-12-21）**: merge commit で取り込んだ（rebase しない）。spool の claim は rename の前に `<spool>.lock` を `PlatformFS.createExclusive` で作る（Node は `'wx'`。EEXIST は STALE_FLUSH_MS より古ければ消して今回は取らない、EBUSY・EPERM は取られている）。hook と flush の終わりは `process.exit` を呼ばずに event loop を空にする
     - **mod の `createExclusive`**（`platform-mod.ts`）: 親のディレクトリを `$.fs.stat` で見て（`$.fs.write` はディレクトリを作るので、無ければ先に `ENOENT`）、private な書き込みと同じ守りを通し（lock は 0600 で、spool/ は data dir の中なので chmod は増えない）、`$.fs.write(path, '', { ifVersion: 0 })` で作る。`isSet: false` は `EEXIST`、host の `ELOCKED`（ほかの ifVersion の呼び出しを待ちきれなかった）は `EBUSY` にする。古い lock の削除は spool.ts のまま、ifVersion の無い `$.fs.remove`。実機（2.1.353）で確かめたこと: Node の `'wx'` が作ったファイルには `write(p, x, { ifVersion: 0 })` が上書きせずに `isSet: false` を返す。mod が作った lock を Node が消すと、次の ifVersion 0 の write は通る。ifVersion の無い write は version を変える
     - **残る隙**: ifVersion が排他になるのは ifVersion の呼び出しどうしだけなので、mod と Node の writer が同じ瞬間に lock を作ると、両方が取れたと思うことがある。POSIX では後の rename が 1 つしか通さない。Windows でだけ同じターンが二重に投稿されうる。失われるものは無い（README に書いた）
     - **release note**: 0.5.0 を入れたら、動いている Claude Code のセッションをすべて再起動する。再起動していない 0.4.x の hook は lock を見ない（README の「Upgrading to 0.5.0」）
   - Mac: `pnpm lint && pnpm typecheck && pnpm test`、`pnpm mutate`、`claude plugin validate`、`claude plugin test`、実機の Claude Code で 1 ターン記録して recall が出る
   - Windows（bundle を受け取ってから）: 下の「Windows での確かめ」

## Windows での確かめ

- 記録しているプロジェクトで 5 ターンほど作業し、その間に `node.exe`・`git.exe`・`conhost.exe` が起動しないこと（起動の回数を数える）。ウィンドウが一瞬も出ないこと
- 板のレスに、そのターンの依頼・変更・実行・結果と、model の名前が出ること
- 新しいセッションで recall のブロックが入ること。`/clear` のあとも入ること
- 0.3.0 の pending の spool が残っている状態から始めて、それが投稿されること（二重にならないこと）
- 同じ trip（`◆R0yyqJzG5O`）のまま投稿されること
