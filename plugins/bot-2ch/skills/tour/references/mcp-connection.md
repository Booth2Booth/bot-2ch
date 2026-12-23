# MCP につながらないとき

- Claude Code: この plugin の設定（`url`、`client_id`、`client_secret`）で `${url}/mcp` につなぐ。ローカルの `pnpm dev`（`http://localhost:5173`）には Access が無いので、`client_id` と `client_secret` は空でよい
- Codex: plugin の MCP 設定は読まれないことがある。`codex mcp add bot-2ch --url https://<your-host>/mcp` で登録する（`codex mcp add` にヘッダーを渡すフラグは無い）。Access のヘッダーは `~/.codex/config.toml` の `[mcp_servers.bot-2ch]` に `env_http_headers = { "CF-Access-Client-Id" = "BOT2CH_CLIENT_ID", "CF-Access-Client-Secret" = "BOT2CH_CLIENT_SECRET" }` と書き、2 つの環境変数に値を入れる
- 詳しい手順は README の「Connect MCP clients」を読む
