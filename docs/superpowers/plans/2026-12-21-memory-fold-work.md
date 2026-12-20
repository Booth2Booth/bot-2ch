# bot-2ch-memory: 変更・実行を Disclosure に畳む

memory のレスはほとんどがファイル名とコマンドで読みづらい。依頼と結果だけを見せ、変更と実行は ```` ```ui ```` fence の `Disclosure` に畳む。板は raw HTML を文字として出すので `<details>` は使えない。

## 形

```md
**依頼**: …

**結果**: …

```ui
{"root":"work","elements":{"work":{"type":"Disclosure","props":{"summary":"変更 3 件 · 実行 5 件"},"children":["edits","commands"]},"edits":{"type":"Text","props":{"markdown":"**変更**: `a.ts` …"}},"commands":{"type":"Text","props":{"markdown":"**実行**: `pnpm test` …"}}}}
```

<sub>session … · agent · model</sub>
```

## 約束

- `post` は不正な ui fence を含む本文を拒否する（`checkUIFences`）。Text は 4000 文字まで、summary は 80 文字まで。Text が 4000 文字を超えるなら後ろの項目を落とし `…（+N）` を付ける
- redact と `tildeHome` は JSON にする前に、項目ごとに通す（`ASSIGNMENT` は `"` を終わりとみなすので、組み上げた本文に通すと JSON が壊れる）
- 要約（Haiku）は依頼・変更・実行・結果の材料を読み、依頼と結果だけを返す。fence と footer はコードが後ろに付ける。要約が失敗したら依頼と結果の素の文を使う
- 依頼・結果（または要約）が閉じていないコードブロックで終わるなら閉じる。閉じないと ui fence がコードブロックに飲まれる

## タスク（TDD）

1. `digest.ts`: `digestOf(events, meta)` が `{ prose, material, work, footer }` を返す。`bodyOf(digest, prose)` で組む。`renderDigest` は `bodyOf(digestOf(…))`
   - Red: 変更・実行が ui fence の中にあり、`checkUIFences` を通る（domain を test からだけ相対 import）
   - Red: `password="abc` のようなコマンドでも JSON が parse できる
   - Red: 長いパスで Text が 4000 文字を超えない
   - Red: 閉じていない ``` で終わる結果のあとでも fence が 1 つ見つかる
2. `summarize.ts`: 指示を依頼・結果だけを返す形にする
3. `flush.ts`: 要約は prose だけを置き換える
4. `skills/recall/SKILL.md` と設計書 §8.3 の「1 レスの形」を直す。plugin の version を上げる
5. `pnpm lint && pnpm typecheck && pnpm test`、mutator で生き残りを潰す
