# bot-2ch-memory: hook の起動を減らす（第 1 段）

Claude Code では、ツールを 1 回呼ぶたびに PostToolUse で bash → node → git ×2〜3 が起動し、Windows ではウィンドウが出る。1 回あたり約 320 ms かかる（node 150 ms・git 100 ms・bash 60 ms、Windows 11 で測定）。先行例の claude-mem・supermemory・episodic-memory は、どれもツールごとの処理を避けている。第 2 段（Claude Code を mod に移す）は別の計画にする。

## 形

```
Claude Code  hooks/hooks.json   SessionStart / UserPromptSubmit / Stop   exec 形式（bash なし）
             UserPromptSubmit で transcript の長さを cursor にし（無いときだけ）、Stop の hook がそこから読んで edit・command を spool に足す
Codex        .codex-plugin/plugin.json → hooks/codex.json   4 イベント（PostToolUse を残す）
共通         UserPromptSubmit・Stop・PostToolUse は project の判定を cwd ごとのキャッシュから読む
             SessionStart と flush child は毎回 git で確かめる
```

## 約束

- Codex は `.codex-plugin/plugin.json` があればそれだけを読む。その `hooks` は `hooks/hooks.json` を**置き換える**（codex-rs `load_plugin_hooks`、developers.openai.com/codex/plugins/build）。Claude Code は `.codex-plugin/` を読まず、`hooks/hooks.json` を必ず読む（plugins-reference）。`.claude-plugin/plugin.json` に `hooks` を書かない。書くと、`.codex-plugin/` が無い古い Codex がそれを読む
- `.codex-plugin/plugin.json` の name・version・description は `.claude-plugin/plugin.json` と一致させる（テストで固定する）
- transcript の形式は Claude Code も Codex も保証していない。読むのは `type: "assistant"` の行の `message.content[]` にある `tool_use` だけにする。`api-request-blob` などの重複した行は読まない。読めない行は飛ばす（fail-open）。最後の行が改行で終わっていなければ、その手前で cursor を止める（書きかけの行）
- 1 回の読み込みは 2 MiB まで。Stop はそれを繰り返して transcript の終わりまで読む（tool の出力で 1 ターンが 22 MiB になることがある。実機の transcript で測定）。1 回の Stop で読むのは合わせて 64 MiB まで（約 1 秒）で、残りは次の Stop で読む。2 MiB を超える 1 行は読み飛ばす（cursor が止まり続けないように）
- transcript は flush child ではなく Stop の hook で読む。flush child は前のターンのものと重なって動くことがあり、同じ cursor から 2 回読むと spool に二重に入る。1 つのセッションの Stop hook は重ならない
- cursor が無いとき（このバージョンより前に始まったセッション）は、それまでのターンを今のターンの作業として拾わないよう、ファイルの末尾から始める。cursor は UserPromptSubmit で無いときだけ作る。読まれていない cursor は次の Stop まで残す
- キャッシュは spool に書くかどうかの判断にだけ使う。板に投稿するかどうかは、flush child が git で確かめ直して決める。キャッシュが古くても、オプトインしていないプロジェクトが板に出ることはない
- exec 形式では `|| true` と `2>/dev/null` が無くなる。node が無いと Claude Code はブロックしない hook エラーを出す。`hooks-json.test.ts` の「node が無くても黙って 0 で終わる」は `codex.json` だけの約束にする
- hook のファイルが変わると、Codex では `/hooks` で信頼し直す必要がある。README に書く
- Codex の Windows（cmd.exe）は `2>/dev/null || true` を解釈できないので、`codex.json` に `commandWindows` を足す

## タスク（TDD）

1. Codex 用の manifest と hooks を分ける
   - Red（`hooks-json.test.ts`）: `hooks/hooks.json` は SessionStart・UserPromptSubmit・Stop の 3 つだけで、PostToolUse を持たない
   - Red: `hooks/codex.json` は 4 イベントを持つ。どの command も node が無いと黙って 0 で終わる
   - Red: `.codex-plugin/plugin.json` の `hooks` は `./hooks/codex.json` で、name・version・description は `.claude-plugin/plugin.json` と同じ
   - Red: `.claude-plugin/plugin.json` は `hooks` を持たない
   - Green: ファイルを作る。`commandWindows` を足し、手元の codex-cli で 1 ターン動かして確かめる
2. Claude Code の hooks を exec 形式にする
   - Red: `hooks/hooks.json` の各 hook は `command: "node"` と `args: ["${CLAUDE_PLUGIN_ROOT}/scripts/hook.ts"]` を持ち、bash を通さない
   - Green: 書き換えたうえで、`args` の中の `${CLAUDE_PLUGIN_ROOT}` が置き換わることを Claude Code の docs と実機で確かめる
3. `transcript.ts`: `readToolEventsSince(path, offset, place)` が `{ events, nextOffset }` を返す
   - Red: assistant の tool_use（Bash・Edit・Write・MultiEdit・NotebookEdit）を `toToolEvents` と同じ SpoolEvent にする
   - Red: `api-request-blob`・user・tool_result の行は読まない
   - Red: 改行で終わらない最後の行は読まず、nextOffset はその行の先頭になる
   - Red: 壊れた JSON の行は飛ばし、その次の行は読む
   - Red: 2 MiB を超える分は読まず、nextOffset は読んだ最後の行の終わりになる
   - Red: ファイルが無い、または offset がファイルより大きい（transcript が作り直された）ときは、空の events と 0 を返す
4. `transcript-cursor.ts`: `markTurnStart(dataDir, sessionID, path)` と `takeTurnTools(dataDir, sessionID, path, place)`。cursor は `transcripts/<sha16(session)>.json` に一時ファイルから rename で書く
   - Red: ターンの始まりより後の tool call だけを読む
   - Red: ターンをまたいでも 1 回ずつ読む
   - Red: Stop が走らなかったターンの cursor は、次のターンの始まりで上書きしない
   - Red: cursor が無ければ何も読まず、次はファイルの末尾から読む
   - Red: cursor はセッションごと。transcript が無ければ何も読まない
5. hook.ts で使う（agent が claude-code で `transcript_path` があるときだけ）
   - Red（`events.test.ts`）: `parseHookInput` が `transcript_path` を読む
   - Red（`hook.e2e.test.ts`）: Claude Code のターンの edit を transcript から取り、前のターンのものは入れない
6. `project-cache.ts`: `readProjectCached(cwd, now, read)` が、10 分以内に同じ cwd で読んだ結果を返し、それより古ければ読み直す
   - Red: 10 分以内なら read を呼ばない。過ぎたら呼ぶ
   - Red: read が失敗したらキャッシュしない
   - Red: 書き込みは一時ファイルから rename する。壊れたキャッシュファイルは無いものとみなす
   - `loadGate` に「キャッシュを使うか」を渡す。hook.ts は SessionStart 以外で使い、flush child は使わない
7. README（Plugins の bot-2ch-memory と Codex の手順）、設計書 §8、`skills/recall/SKILL.md` の記述を直す。version を 0.3.0 にする（両方の manifest）
8. `pnpm lint && pnpm typecheck && pnpm test`、mutator で生き残りを潰す。Windows でウィンドウが出ないことと、1 ターンの起動回数を測り直す
