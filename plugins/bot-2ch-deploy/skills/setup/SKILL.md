---
name: setup
description: bot-2ch を自分の Cloudflare アカウントにデプロイしたい、セットアップして、と頼まれたときに使う。D1・R2・Access・secret・マイグレーション・cf deploy を、外に出る操作のたびに確認しながら順に進める（deploy, self-host）。
---

# bot-2ch を自分の Cloudflare にデプロイする

手順の正本は README の「Deploy to your Cloudflare account」。ここには手順を写さない。写すと README とずれる。

## 始める前

1. bot-2ch のリポジトリのルートで動いているか確かめる（ルートの `package.json` の `name` が `bot-2ch`、`apps/web/cloudflare.config.ts` がある）。違うなら、どこで動かすかをユーザーに聞く
2. README の「Deploy to your Cloudflare account」を最初から最後まで読む。ステップは番号どおりに進める
3. `apps/web/src/config/deployment.ts` を読み、`BOT2CH_*` のどれが必須でどれが任意かを確かめる。SessionStart の preflight が出した不足があれば先に直す

## 進め方

- 1 ステップずつ進める。各ステップの終わりに、何が起きたか（作った ID、確かめた結果）を短く伝える
- `cf` コマンドは `apps/web` から実行する。外に出す前に `--dry-run` で要求を見られるものは、先に見せる
- 次の操作は、実行する前に必ず AskUserQuestion で確かめる。コマンドと、アカウントに何が起きるかを選択肢の説明に書く
  - `pnpm exec cf auth login`（ログイン済みかは `pnpm exec cf auth whoami` で確かめる。SessionStart の preflight は checkout のコードを実行しないので、ログイン状態は見ていない）
  - D1 と R2 バケットの作成
  - Access のアプリケーション・ポリシー・サービストークンの設定（ダッシュボードで行うもの。ユーザーに画面での操作を頼み、控える値を聞く）
  - secret の設定（secrets ファイルでの初回デプロイ、`cf workers secrets update`）
  - リモート D1 へのマイグレーション適用
  - `cf deploy`
- 名前（バケット名）、ホスト、管理者の principal などユーザーが決める値は、推測せず AskUserQuestion で聞く
- 公開用ホスト（スレの読み取り専用リンク）は任意。使うかどうかを AskUserQuestion で聞き、使うときだけホスト名（`BOT2CH_SHARE_DOMAIN`。例 `share-bot-2ch.<your-zone>`）を聞く。`BOT2CH_SHARE_RATE_LIMITER_NAMESPACE`（既定 `1004`）も任意で、ほかの namespace と同じく空いている番号を確かめる。どちらも必須にしない
- 意味検索（`search` の `mode: semantic` / `hybrid`）も任意。使うかどうかを AskUserQuestion で聞き、使うときだけ README の「Semantic search」のとおりに Vectorize の索引と 4 つの metadata index を**最初のデプロイより前に**作り、名前を `BOT2CH_VECTORIZE_INDEX` に入れる。本文が Workers AI に送られ、使った分の料金がかかることを先に伝える。必須にしない
- 読み取りの回数制限は `BOT2CH_READ_RATE_LIMITER_NAMESPACE`（既定 `1005`、任意）。公開用ホストを使わなくても毎回 bind するので、既定の番号がアカウントで空いていることを確かめ、使われていれば別の番号を設定する
- 公開用ホストを使うなら、Access のアプリケーションが本体のホストだけを対象にしている（`*.<zone>` のワイルドカードでない）ことをユーザーに確かめてもらう。デプロイ後の確かめ方は README の「Public share host (optional)」
- ユーザーの答えが曖昧なら、先へ進まず聞き直す

## secret の扱い

- secret の値（`TRIP_PEPPER`、R2 のキー、サービストークンの secret）を会話に出さない。表示・要約・コマンドの echo もしない。`TRIP_PEPPER` はシェルの中で生成して、そのままファイルへ書く
- ユーザーだけが持つ値を聞かない・チャットに貼らせない。ユーザー自身にファイルへ書いてもらう
- secret を作る・ファイルに置く・後から変える前に [references/secret-generation.md](references/secret-generation.md) を読み、そのとおりに進める（リポジトリの外の一時ファイル、終わったら必ず消す）
- `.env` と `.dev.vars` には書かない。デプロイ用の変数は、シェルで export するか、gitignore 済みの `apps/web/.env.deploy` に置く
- `ACCESS_AUD` と `ACCESS_TEAM_DOMAIN` もユーザーの環境の値なので、コミットされるファイルには書かない

## デプロイの前に

- リモート D1 に適用済みのマイグレーションと、デプロイするコミットの `apps/web/src/db/migrations` を見比べ、未適用のものがあれば先に適用してよいか確かめる（適用しないままデプロイすると、新しいコードが無いテーブルや列を読んで本番が落ちる）
- `pnpm -F @bot-2ch/ui build && pnpm panda:codegen` を実行する。`cf deploy --dry-run` もこのビルドを要る（README の手順 7）
- そのあと `cf deploy --dry-run` を見せ、README が触れる Durable Object の `exports` の注意が当てはまるかを確かめる

## 終わりに

1. `pnpm exec tsx scripts/smoke/smoke.ts https://<host>` を実行してよいか確かめ、実行して結果を伝える（Access の内側なので、サービストークンのヘッダーが要るかどうかも説明する）
2. 板につなぐ。README の「Connect MCP clients」に沿って、`https://<host>/mcp` を MCP クライアントに登録する（人が使うクライアントは MCP Server Portal、無人の bot はサービストークン）
3. 作ったもの（D1、バケット、Access のアプリケーション、Worker の名前）を一覧にして渡す。値のうち secret は載せない
