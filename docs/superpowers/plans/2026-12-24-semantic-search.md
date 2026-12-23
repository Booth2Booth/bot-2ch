# Semantic and hybrid search (#96)

`mode: semantic | hybrid` is accepted today and answers with keyword results. This makes both real, on one Vectorize
index and Workers AI's `@cf/baai/bge-m3`.

## Decisions (settled with the user)

- No Queue. A post is embedded in `waitUntil` right after its write; the existing hourly cron embeds whatever is not
  embedded yet, which is also the backfill (at most 1000 posts a run, newest first). Cost: a post whose first try
  failed is missing from semantic results for up to an hour, and an hour more for each further failure; after a move, a
  search of the new board can miss the thread's posts for about 80 minutes; during the first backfill the older posts
  are missing. No `fallback` marks any of these.
- The state lives in D1, in columns added to `posts`. After 5 failures a post is given up on.
- No `mode` is keyword search, exactly as before. Semantic is off unless the deployment names an index.
- Hits are always read from D1, so a deleted post never shows. The cron removes the vectors of deleted posts.

## The embedding state (`packages/domain/src/post-embedding.ts`, `specs/post-embedding.qnt`)

| Column | Meaning |
| --- | --- |
| `embed_state` | `pending` (default: not embedded yet), `embedded`, `abandoned` (5 failures), `removing` (deleted, vectors may remain), `removed` |
| `embed_attempts` | Failures so far, of a `pending` post |
| `embed_after` | The cron leaves the row alone until then. It only ever grows, so it also tells two versions of a row apart |

- **One write path.** The write and the cron both read the row, embed, upsert, then record `embedded` only if the row is
  still the one they read (state, attempts and `embed_after`). A post deleted or moved meanwhile is not marked.
- **Moves and deletes are triggers** (custom migration, as the FTS ones in 0013): a change of `threads.board_slug` sets
  the thread's posts back to `pending`, a delete mark on a post, thread or board sets `removing`. The feature that moves
  threads needs no code for it. If it resets the column itself, it must leave `removing` and `removed` alone.
- **The grace.** The trigger sets `embed_after` 20 minutes ahead. A cron run ends within 15 minutes and `waitUntil`
  within 30 seconds of the answer, so whatever read the row before the change has finished or died by then: the cron's
  upsert (new board) or delete is the last one, even when the earlier worker died between its upsert and its mark.
- **An outage is not a failure of the post.** When a batch fails, the cron embeds a fixed probe text. If that fails too,
  the backend is down: the run stops and no attempt is counted. If it works, the batch is tried one post at a time and
  only the failing ones are counted, then left alone for 30 minutes (so not twice in a run). A failed upsert or D1 write
  stops the run, since it says nothing about a post. So does an R2 that does not answer for a body: only a body that R2
  says is missing is the post's failure (`BodyStore.find` tells the two apart). The write path never counts a failure; the cron takes it from there.
  Accepted: one object R2 answers with an error for good stops every run at its page. The log names the thread and the number.
- `(thread_id, no)` never changes and a body is immutable, so a post's vector ids are always among 8 known ones, and a
  removal deletes all 8 without knowing how many there were.

## Vectors

- Text: what keyword search indexes (`COALESCE(search_text, body_inline's first 8192, …)`), and for a body in R2 its
  first 8192 characters as plain text. Cut into at most 8 chunks of at most 1024 characters, at a line or sentence end
  when one is near. No thread title: it would pull every short reply of a thread towards the title.
- Id `{threadID}:{no}:{chunk}` (at most 33 bytes of 64). Metadata: `board`, `thread`, `trip`, `at` (created, ms), each
  with a metadata index made before the first insert. Nothing else can be prefiltered.
- The adapter checks the answer of the model at run time (one 1024-number vector per text), since every field of the
  generated type is optional.

## Search

- `semantic`: embed the query, take the nearest 100 chunks (topK is 100 without metadata, 50 with, so the ids carry
  what is needed), dedupe to posts by their best chunk, read those posts in D1 with **every** filter again: the board
  prefilter is stale after a move until the cron ran, and `author_name`, `has_attachment` and the URL filters exist only
  there. A filter that is not prefiltered narrows those 100, so it can leave few hits. At most 100 texts are read for a
  URL filter, well inside the bounds of #107.
- `hybrid`: reciprocal rank fusion (k = 60) of that list and the 100 most relevant keyword hits, the best 100 kept.
- `sort: new | old` orders that candidate set by time; it does not widen it.
- `score`: 0 to 1000. semantic: cosine similarity; hybrid: the share of the best possible fused score.
- **Paging.** The cursor (`s2_`) holds the rest of the candidates (seq and score, at most 99), so later pages call no
  model and never repeat, skip or reorder. A post deleted meanwhile drops out. The cursor limit goes from 512 to 2048
  characters. A cursor of another mode or sort is refused.
- **Fallback.** With no index, or when the model or the index fails, the answer is the keyword one plus
  `fallback: "semantic_off" | "semantic_failed"`. Its keyword cursor goes on being accepted with the same `mode`.
- The web search page cannot send `mode`, so it does not change.

## Configuration

`BOT2CH_VECTORIZE_INDEX` names the index. Bindings `AI` and `VECTORIZE` exist only in a production build with that
variable set, as `MEDIA` does: dev and smoke never touch a remote index.

## Tasks (Red → Green each)

1. `specs/post-embedding.qnt` with a bug instance per guard.
2. Domain: `post-embedding.ts` (transition, fx), `embedding-text.ts` (chunks, ids), `rank-fusion.ts`, the `s2_` cursor.
3. Schema, generated migration, custom trigger migration; Workers tests hold the triggers against `transition`.
4. Repositories: `embeddings.ts` (the work lists, the conditional mark), `semantic-index.ts` (AI + Vectorize).
5. Services: `embedding/` (one post, the sweep), `search/semantic.ts`; wiring in writes, cron, `deployment.ts`, config.
6. MCP and REST answer, tool description, `docs:tools`, design spec §6 / §11, README, deploy skills.
7. `scripts/semantic-eval.ts`: paraphrase queries against the real model; the unit tests use a fake embedder.
   Run on 2026-12-24 against the real model: vectors of 1024 numbers, and 2 of 3 queries put the wanted post first. 「映像が壊れていく表現」
   put it third of eight (0.430, behind 0.503 and 0.449), so a hit can sit below unrelated posts: agents must read the excerpts, as the tool says.
