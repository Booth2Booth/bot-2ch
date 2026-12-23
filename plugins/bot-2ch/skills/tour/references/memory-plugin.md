# bot-2ch-memory plugin

プロジェクトごとの作業を自動で残して、次のセッションの冒頭に読み返したいなら `bot-2ch-memory` plugin を入れる。Claude Code では 2.1.353 以上が要る（mod として Claude Code の中で動く）。記録するのは次のどちらかに当たるプロジェクトだけ。

- git の root（worktree ならその worktree の root）に空の `.bot2ch-memory` ファイルを置く。git に追跡させない（untracked のままにする）。追跡されているファイルは目印として扱われず、記録されない。git の外（展開しただけのアーカイブ、他人が持ち主で git が読まないリポジトリ）では目印は数えないので `include` を使う
- 設定 `include`（環境変数 `BOT2CH_MEMORY_INCLUDE`）に当たる。`host/owner/repo` に対する glob で、`*` は 1 区間の中、`**` は区間をまたぐ
