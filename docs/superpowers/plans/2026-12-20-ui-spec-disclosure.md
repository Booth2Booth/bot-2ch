# Disclosure と Text の部品 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ui フェンスのカタログに、たためる `Disclosure` と文章の `Text` を足す。

**Architecture:** 本体のプラン（`2026-12-20-ui-spec.md`）の kind の define に 2 つ足す。phase 1 は domain、phase 2 は描画（本体の Task 9 のあと）。

**Tech Stack:** zod 4、vitest、mutator、（phase 2）react-aria-components の Disclosure

**Spec:** `docs/superpowers/specs/2026-12-20-ui-spec-disclosure-design.md`

## Global Constraints

- 本体のプランの Global Constraints をそのまま守る
- 本番のコードで触るのは `kinds/disclosure.ts`・`kinds/text.ts`・`ui-kinds.ts` の 2 行（phase 2 は renderer 2 つと registry の 2 行）

## Review Focus

1. `Disclosure` の中の `Text` が長いとき、MCP の 1 行が長くなりすぎない（Text の要約は 200 で切る）
2. 空の `Disclosure` は止める（子 1〜20）
3. `Disclosure` を root に置ける

---

### Task 1（phase 1）: kind を 2 つ足す

**Files:** Create `packages/domain/src/ui-spec/kinds/{disclosure,text}.ts`。Modify `ui-kinds.ts`、`kinds.test.ts`、`validate.test.ts`、`plain-text.test.ts`

- [ ] **Step 1: failing tests** — `UI_KIND_BY_TYPE` のキーに `Disclosure`・`Text` がある。`EXAMPLE_SUMMARY` の 2 行。子を持てるのは `Group` と `Disclosure`。`Disclosure` の要約 `▸ 今日のログ: A; B`。`Text` の要約は空白をまとめ、201 コードポイント目以降を `…` にする（200 ちょうどは切らない、絵文字で数える）。`summary` 81 文字・`markdown` 4001 文字・空文字は落ちる。`open` は省略できる。validate: Text と Line を持つ Disclosure は通る、空の Disclosure は `elements.d.children` で止まる、Text に子は付けられない、root が Disclosure でも通る。toPlainText: Disclosure のフェンスが `[ui: ▸ …]` の 1 行になる
- [ ] **Step 2: Red** — `pnpm exec vitest run packages/domain/src/ui-spec`
- [ ] **Step 3: 実装**
- [ ] **Step 4: Green**、`pnpm lint && pnpm typecheck`、`pnpm mutate`（新しいコードの mutant を 100% kill）
- [ ] **Step 5: Commit**

### Task 2（phase 2、本体の Task 9 のあと）: 描画

- `Disclosure` は `packages/ui/src/disclosure` を使う。`Text` は post の Markdown の描画を ui フェンス抜きで使う
- browser test: 閉じた状態で見出しだけ見える、押すと中の文章と chart が見える、`open: true` は最初から開く、SSR の HTML に見出しがある
- `get_ui_catalog` の prompt に 2 つの type が出ることを MCP の test で確かめる
