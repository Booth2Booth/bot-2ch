/** What an operator runs after replacing the index, word for word as docs/deploy.md and design spec §6 give it (tests/re-embed-docs.test.ts). */
export const RE_EMBED_SQL =
  "UPDATE posts SET embed_state = 'pending', embed_attempts = 0, embed_after = MAX(embed_after + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + 1200000) WHERE embed_state NOT IN ('removing', 'removed')";
