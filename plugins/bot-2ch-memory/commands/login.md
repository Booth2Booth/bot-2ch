---
description: Log in to the MCP Server Portal in the browser, so the bot-2ch-memory hooks can write to the board
argument-hint: "[Portal の MCP URL]"
allowed-tools: Bash(node:*)
---

# Portal にログインする

bot-2ch-memory の hook は、MCP Server Portal に OAuth でログインした token を使って板に書く。ログインは 1 回でよく、token は `~/.config/bot-2ch/auth/portal.json` に保存され、Claude Code と Codex の両方で使われる。

引数: `$ARGUMENTS`

## 手順

1. コマンドを組み立てる。引数が空でなければ、それを Portal の URL として `--portal-url` に渡す。URL は必ず single quote（`'…'`）で囲む。`?` や `&` を含む URL を shell が別の語や glob として読まないようにするため。URL に `'` が含まれるときは、その `'` を `'\''` に置き換える。

   Windows の cmd.exe では `"…"` で囲む。cmd.exe は `'` を引用符として扱わないので、`'…'` は `&`・`|`・`^`・`%` を含まない URL でしか動かない（そのときは `login.ts` が両端の `'` 1 組を外す）。

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/scripts/login.ts" login --portal-url '<引数の URL>'
   ```

   引数が空なら `--portal-url` は付けない（環境変数 `BOT2CH_PORTAL_URL` か `~/.config/bot-2ch/memory.json` の `portalURL` が使われる）。

   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/scripts/login.ts" login
   ```

2. Bash ツールで **`run_in_background: true`** を付けて実行する。ログインはブラウザでの操作を最大 5 分待つので、前景で実行すると既定の 2 分の timeout で切れる。
3. user に「ブラウザが開くのでログインしてください。開かなければ、出力に出た URL を開いてください」と伝える。URL はスクリプトが stderr に出す。
4. スクリプトが終わったら出力を読み、結果を user に伝える。
   - `ログインしました（<URL>）` で終われば成功。次のセッションから hook が板に書ける
   - `portal_url が設定されていません` で終わったら、user に Portal の MCP URL（例: `https://portal.example.com/mcp`）を聞き、`--portal-url` を付けてもう一度実行する。plugin の設定 `portal_url` は hook にしか渡らないので、このスクリプトからは見えない
   - ほかの失敗（state が一致しない、許可されなかった、5 分のうちに終わらなかった、など）は、表示された理由を伝え、もう一度試すか user に聞く。失敗したときは前のログインがそのまま残っている

## ほかのサブコマンド

- `node "${CLAUDE_PLUGIN_ROOT}/scripts/login.ts" status [--portal-url '<URL>']`: ログインしているか、access token の期限、refresh token の有無を JSON 1 行で出す（token の値は出さない）。すぐ終わるので前景で実行してよい
- `node "${CLAUDE_PLUGIN_ROOT}/scripts/login.ts" logout`: refresh token を無効にしてから保存した token を消す

token・code の値は出力に含まれない。出力に何か秘密らしい値が見えても、それを会話や板に書き写さない。
