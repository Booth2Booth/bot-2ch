# secret の作り方と渡し方

- secrets ファイルは docs/deploy.md のとおりリポジトリの外（`mktemp`）に作り、`cf deploy` が終わったら、成功しても失敗しても消す。消したことを確かめて伝える
- 値の入れ方は 2 通りだけ。エージェントは secret の値を聞かない・受け取らない・echo しない
  - 生成できる値（`TRIP_PEPPER`）は、シェルの中で `openssl rand -base64 32` から直接ファイルへ書く。画面には出さない
  - ユーザーだけが持つ値（`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、サービストークンの secret など）は、ユーザー自身にファイルへ追記してもらう。たとえば `!` を頭に付けたコマンド（`! printf 'R2_SECRET_ACCESS_KEY=%s\n' "$(pbpaste)" >> "$SECRETS"`）かエディタで行う。チャットに貼らせない。ファイルのパスだけを伝え、追記できたかは行数やキー名だけで確かめる（値は読まない）
  - 初回デプロイの後に変える secret は、ユーザー自身が `cf workers secrets update` を自分の stdin で実行する
