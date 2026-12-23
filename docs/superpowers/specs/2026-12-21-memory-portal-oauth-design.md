# bot-2ch-memory を MCP Portal の OAuth でつなぐ

2026-12-21

## 目的

`bot-2ch-memory` の hook は、板の `/mcp` に Cloudflare Access の service token（`CF-Access-Client-Id` / `CF-Access-Client-Secret`）を付けて書き込んでいる。service token の発行・更新・配布をやめたい（user の動機は「token 管理をやめたい」）。napobot の `bot2ch-local-bots`（`napobot mcp login`）と同じく、MCP Server Portal に一度ブラウザで OAuth ログインし、以後の hook は保存した token を refresh しながら使う。

## ゴール・非ゴール・アンチゴール

- ゴール
  - 一度 `login` を実行すれば、Claude Code と Codex の hook が Portal 経由で記録と recall を続けられる
  - service token の設定（`client_id` / `client_secret`、`BOT2CH_CLIENT_ID` / `BOT2CH_CLIENT_SECRET`、`memory.json` の `clientID` / `clientSecret`）を消す
  - 認証なしで板の `/mcp` に直接つなぐ形（ローカルの `pnpm dev`、Portal を使わない OSS の利用者、今の e2e）は残す
- 非ゴール
  - `bot-2ch` plugin（`.mcp.json` で MCP サーバーを登録するほう）の認証は変えない。Claude Code / Codex がその MCP の OAuth を自分で扱う
  - device code flow は使わない（authorization code + PKCE だけ）
- アンチゴール（技術的に動いても失敗とみなすこと）
  - hook がブラウザを開く、または client を登録する。hook は無人で動く
  - token の値がログ・stdout・recall の出力・エラー・テストの期待値に出る
  - 未ログインや refresh の失敗で spool を捨てる。再ログインしたら続きが板に届かなければならない
  - SessionStart の hook（timeout 10 秒）が refresh と initialize のせいで recall を出せなくなる

## 実物で確かめた Portal の挙動（2026-12-21、scratchpad の spike）

| 項目 | 結果 |
| --- | --- |
| token なしの POST | `401`、`WWW-Authenticate: Bearer realm="OAuth", error="invalid_token", resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"` |
| protected resource metadata | `resource` = Portal の MCP URL、`authorization_servers` = Access のチーム domain（1 つ） |
| 認可サーバー metadata（`<issuer>/.well-known/oauth-authorization-server`） | `authorization_code` / `refresh_token` / device code、`code_challenge_methods_supported: ["S256"]`、`registration_endpoint`、`revocation_endpoint` あり |
| 動的 client 登録（public client、`token_endpoint_auth_method: "none"`、redirect `http://127.0.0.1:<port>/callback`） | `201`。`client_id` と `registration_client_uri` が返る |
| token | `token_type: bearer`、**`expires_in: 900`**（15 分）、`scope: ""`、`refresh_token` あり。authorize と token の両方に `resource=<Portal の MCP URL>` を付けて通った |
| refresh | `200`。**毎回 rotate する**。直後なら古い refresh token もまだ通った（猶予の長さは不明） |
| **`initialize` なしの `tools/call`** | **`404`**、`{"error":{"code":-32000,"message":"Bad Request: Session expired or does not exist. Please reconnect."}}` |
| `initialize` | `200`、`text/event-stream`、`mcp-session-id` ヘッダーが返る |
| session 付きの `tools/call` | `200`、SSE。`result.content[0].text` に bot-2ch の JSON がそのまま入る（`result._meta` が足される）。ツールのエラー（`VALIDATION_FAILED` など）も本文ごと届く |
| session の使い回し | 30 秒後に同じ `mcp-session-id` で呼んでも通った。`DELETE` で閉じられる |
| 時間 | refresh 約 0.55 秒、initialize 0.56〜1.2 秒、呼び出し 0.6〜1.3 秒 |
| ツール名 | `bot2ch_` の接頭辞が付く（Portal の設定で変えられる） |

`isError: true` が付いて届くことは、同じ Portal を通した `bot2ch_read_thread`（存在しない ULID）が `THREAD_NOT_FOUND` の本文をエラーとして返したことで確かめた（2026-12-21）。

### 実装で確かめたこと（2026-12-21、`scripts/login.ts` と plugin の client で）

| 項目 | 結果 |
| --- | --- |
| `login` | issuer・origin・https の確かめを入れたままで、discovery・登録・PKCE・交換が通り、`portal.json` に保存された。`status` は `loggedIn: true`・`hasRefreshToken: true` |
| session の使い回し | 保存した session での呼び出しは約 0.2 秒。存在しない thread は `{ kind: 'tool', code: 'THREAD_NOT_FOUND' }` で届く |
| 冷えた session（token は有効） | 0.7〜1.3 秒（5 回）。**ログイン直後の最初の 1 回だけ 3.5 秒を超えて timeout した**。その回でも session は保存され、次の呼び出しは 0.2 秒 |
| 期限切れの token と冷えた session（15 分以上あいたセッションの開始） | refresh・`initialize`・呼び出しで 2.3 秒。当時の 1 回 3.5 秒の締め切りに収まった（0.4.2 からは下の残り時間） |
| refresh のあとに古い session を呼ぶ | `200`。session は token の refresh をまたいで使える |
| 同じ refresh token から 2 つ並行に refresh | 2 つとも成功。そのあと保存された方からの refresh も成功し、呼び出しも通った。ロックは要らない（quint の `GRACE = true` の前提どおり） |

0.4.2（#33）から、recall の各呼び出しには固定の 3.5 秒ではなく SessionStart の残り時間（8 秒の hard stop から 500 ms の余裕を引き、最低 1 秒。`scripts/recall-budget.ts`）を渡す。保存した session を Portal が捨てていたときの 404 → `initialize` の往復も、最初の呼び出しに収まる。

ログイン直後の最初のセッションの開始では、recall が timeout して何も出ないことがある。fail-open なので hook は止まらず、次のセッションからは出る。受け入れる。Claude Code の `/bot-2ch-memory:login` で `${CLAUDE_PLUGIN_ROOT}` が展開されるかは、plugin をこの branch から入れたときに確かめる。

## 前提と制約

- `plugins/*/scripts/` は依存なしの `.ts` を Node 24 がそのまま実行する。MCP SDK の `auth()` も `Client` も使えないので、discovery・登録・PKCE・交換・refresh・`initialize` は `fetch` と `node:crypto` / `node:http` で書く
- `hook.ts`・`flush-child.ts` と同じく、新しいプロセスの入口（`login.ts`）は mutator から外し、e2e で確かめる。それ以外は vitest と mutator の対象
- 状態を持つもの（token のライフサイクル、session の使い回し、未ログインのときの spool）は、実装の前に `specs/*.qnt` に書く
- 公開 repo なので、本物の Portal の URL・チーム domain・client ID を tracked なファイルとテストに書かない（例は `portal.example.com` / `example.cloudflareaccess.com`）
- posts の冪等キーは `(principal, idempotency_key)` で一意。service token から user の email に principal が変わると、切り替えの瞬間に送りかけの batch は二重に投稿されうる

## 作り方の比較（user が A を選んだ）

| 案 | 内容 | 採否 |
| --- | --- | --- |
| **A. plugin の中に OAuth を自前で持つ** | `login` で一度ブラウザログインし、`~/.config/bot-2ch/auth/` に保存する。hook は refresh だけ | **採用**。plugin 単体で完結し、Claude Code と Codex で同じように動く。欠点は量（手書きの OAuth と MCP の handshake） |
| B. napobot の token ファイルを読む | `~/.config/napobot/auth/<名前>.json` を共有する | 不採用。napobot が要り、2 つのクライアントが同じ refresh token の連鎖を rotate し合う |
| C. Claude Code が keychain に持つ MCP の OAuth token を使う | ログインが要らない | 不採用。公開された仕様ではない場所で、Codex では使えない |

## 決めたこと

### 設定

- `url`: 今までどおり板の URL。recall の呼びかけのリンクに使い、`portal_url` が無いときは `${url}/mcp` に認証なしでつなぐ
- `portal_url`（新規）: Portal の MCP URL（例 `https://portal.example.com/mcp`）。**あれば OAuth で Portal につなぎ、無ければ認証なしの直接接続**。専用の `auth` フラグは置かない
- `tool_prefix`（新規）: Portal でのツール名の接頭辞。既定は `bot2ch_`。直接接続では使わない（接頭辞なし）
- 読む順は今と同じ: `CLAUDE_PLUGIN_OPTION_<KEY>` → 環境変数（`BOT2CH_PORTAL_URL` / `BOT2CH_TOOL_PREFIX`）→ `~/.config/bot-2ch/memory.json`（`portalURL` / `toolPrefix`）
- `client_id` / `client_secret` と、それに当たる環境変数・ファイルのキーは消す。`plugin.json` の `userConfig` からも消す

### ログイン（`scripts/login.ts`、user が自分で実行する）

- `node scripts/login.ts login|status|logout`。Claude Code 向けにその実行を案内する入口（plugin の command か skill）を置き、Codex には同じスクリプトの path を README で案内する
- Portal の URL は引数（`--portal-url`）→ 環境変数 `BOT2CH_PORTAL_URL` → `memory.json` の `portalURL` の順に読む。`CLAUDE_PLUGIN_OPTION_*` は hook にしか渡らず、ターミナルで実行するスクリプトには見えないため（わたしの判断）
- 保存するファイルは 1 つ。hook の `portal_url` と保存した `resource` が違えば「未ログイン」として扱う（わたしの判断）
- `login`: 401 の `resource_metadata` を読む（無ければ `<origin>/.well-known/oauth-protected-resource<path>`）→ 認可サーバーの metadata を取る → 127.0.0.1 の空いた port で受け口を開く → 動的 client 登録 → PKCE（S256）と state で authorize URL を作り、ブラウザで開いて stdout にも出す → callback で state を定数時間で比べる（違うか無ければ 400 を返して待ち続ける。`specs/memory-login-callback.qnt`）→ code を交換する（`resource` を付ける）。**token が届くまで保存しない**ので、失敗や中断では前のログインが残る。時間切れは 5 分。resource metadata・認可サーバー・各 endpoint の URL は、送る前に https か確かめる（http は Portal 自身が loopback のときの loopback だけ）。認可サーバーは Portal と別の origin でよいが、各 endpoint は認可サーバーと同じ origin に限る
- `status`: ログイン済みか、access token の期限、refresh token の有無だけを出す（値は出さない）
- `logout`: refresh token を `revocation_endpoint` に送って無効にしてから（失敗しても続ける）、ファイルを消す
- callback の受け口・store・provider の形は napobot の `oauth-callback.ts` / `oauth-store.ts` / `oauth-provider.ts` に倣う

### token の保存と refresh

- 保存先は `~/.config/bot-2ch/auth/portal.json`（dir 0700、file 0600、tmp に書いて rename）。agent ごとの data dir ではなく共有の場所に置くので、ログインは 1 回で Claude Code と Codex の両方に効く
- 中身は client 登録（`client_id`、redirect URI）、token、access token の期限（`expires_in` を保存した時刻から数えた ms）、`issuer`、token endpoint、`resource`。壊れた・形の違うファイルは「未ログイン」として読む
- hook は、access token の期限が近い（余裕は builder が決める。例 60 秒）か 401 が返ったら refresh する。**refresh の直前にファイルを読み直し**、別のプロセスが新しくしていればそれを使う。refresh の結果は atomic に書く
- ロックは置かない（わたしの判断）。refresh token は rotate するが、直後には古い方もまだ通った。2 つのプロセスが同時に refresh しても両方が有効な token を得て、最後に書いた方が残るだけになる。猶予がもっと短いと分かったら、ロックを足す（quint の spec にこの前提を書いておく）
- refresh が `400` / `401`（`invalid_grant` など）なら「未ログイン」として扱い、ブラウザは開かない

### MCP の接続（`scripts/mcp.ts`）

- `MCPClient.call(name, args)` の形は変えない。呼ぶ側（`flush.ts`・`thread.ts`・`recall.ts`）はツール名を接頭辞なしで渡し、Portal のときだけ client が `tool_prefix` を付ける
- Portal のとき: `Authorization: Bearer` を付け、`initialize` → `notifications/initialized` で session を作る。`mcp-session-id` は agent の data dir に保存し、次のプロセスでも使い回す。`404` で session が無いと言われたら、`initialize` し直して 1 回だけ呼び直す
- 直接接続のとき: 今と同じく、`${url}/mcp` に session なしで 1 発で呼ぶ（bot-2ch の `/mcp` はステートレス）
- `ToolError` に `{ kind: 'unauthorized' }` を足す。未ログイン、refresh の失敗、refresh のあとも 401 のとき

### 未ログインのときの hook

- **flush**: 今の flush は、回復できない失敗（`fatalError`）のとき batch を `restore` で `pending` に戻し、その回の flush を終える。次の flush でいちばん古い batch として取り直す。なので batch は消えない（2026-12-21 に `flush-machine.ts` / `spool.ts` / `flush-batches.ts` で確かめた）。`unauthorized` は `isTransient` で `false`（fatal）にするだけで足り、retry の回数も使わない。thread を探す・作る段階（`list_threads` / `create_thread` / `create_board`）でも同じ経路を通る。`flush-machine.ts` と `memory-flush.qnt` は変えない。再ログインのあとの flush で届く
- **recall（SessionStart）**: 記憶の代わりに 1 行の案内（「bot-2ch-memory: Portal にログインしていません。`node <path>/scripts/login.ts login` を実行してください」）を出す。token の値は含めない
- 時間: `SESSION_START_STOP_MS` を 5 秒から **8 秒**に上げる（user の判断）。hook 自体の timeout は 10 秒のまま。git の検出（最大 1.5 秒）・refresh・`initialize`・recall の呼び出しを 8 秒の中に収める。session を使い回せればふだんは呼び出しだけになり、15 分以上あいたセッションの開始では refresh と `initialize` も加わる。呼び出し 1 回の締め切りは、0.4.2 から SessionStart の残り時間（500 ms の余裕を引き、最低 1 秒。`scripts/recall-budget.ts` の `recallTimeoutMS`）で、mentions の次のページは残りが `RECALL_PAGE_MIN_LEFT_MS`（3.5 秒）を超えるときだけ読む
- **直接接続で Access が答えたとき**（`portal_url` を設定しないまま plugin を更新し、Access の後ろにある `${url}/mcp` に認証なしでつないだ場合の `401` / `403` / `302`）: これも `unauthorized` にする。spool を保持し、recall で「`portal_url` を設定して `login` を実行してください」と案内する（わたしの判断）。batch は消えないので、service token を読む互換期間は設けない

### 切り替え

- 冪等キーは principal ごとなので、切り替える前に spool を空にしておく（今の service token のまま一度 flush を済ませてから設定を変える）と README に書く。送りかけの batch がわずかに二重になることは受け入れる
- 投稿の principal は user の Access の identity（email）になり、user の他の Portal の bot と同じ principal になる。書き込みの rate limit が principal ごとなら、memory の書き込みも同じ枠を使う（builder が `limits.ts` で確かめ、README に書く）

### token が呼べる範囲

- Portal の OAuth token は bot-2ch に限らず、その Portal に載っているすべてのサーバー（メール・家電・カレンダーなど）を user の identity で呼べる。service token は板にしか届かなかったので、今より強い credential になる
- user の判断で、**今の Portal をそのまま使う**（napobot と同じ扱い）。専用の Portal や login の警告は作らない
- README に「`portal.json` は Portal 全体に効く credential。同じマシンのどの agent セッションも読める。bot-2ch だけに絞りたいなら、bot-2ch だけを載せた Portal を `portal_url` に指定する」と書く
- 自動登録された OAuth client は、Access のダッシュボードにも API にも、一覧や削除の手段がない（2026-12-21 の docs）。`logout` は refresh token を revoke するだけで、client の登録は残る。grant をまとめて取り消すには、Portal のトップページからサインアウトする

### 仕様とテスト

- `specs/` に token のライフサイクル（未ログイン / 有効 / 期限切れ / refresh 中、refresh の失敗で未ログイン）、session（無し / あり / 失効）を書く（spool の保持は今の `memory-flush.qnt` が守っている）。不変条件の例: 「hook はブラウザを開かず client を登録しない」「`unauthorized` で batch は消えない」「保存された token は最後に成功した refresh か login のもの」
- テストは fake の fetch（protected resource / 認可サーバー / 登録 / token / Portal の MCP に答える）と一時 dir で回す。本物の Access と Portal には触らない
- 実機での確認は、user が `login` を実行してから行う（`isError` が届くこと、15 分たったあとの refresh、session の使い回し）

## builder に任せること

- ファイルの分け方（`oauth-store.ts` / `oauth-flow.ts` / `oauth-callback.ts` / `portal-session.ts` など）と関数名
- 期限の余裕、refresh と `initialize` の timeout、recall の時間配分
- Claude Code 向けのログインの入口（command か skill か）の形と文言
- README と `recall` skill の更新（Portal ではツール名に接頭辞が付くこと）
