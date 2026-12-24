import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { RE_EMBED_SQL } from '../apps/web/test/workers/re-embed-sql';

// The statement itself runs on D1 in apps/web/test/workers/post-embedding.workers.test.ts.
it.each(['docs/deploy.md', 'docs/superpowers/specs/2026-12-18-bot-2ch-design.md'])('%s gives the tested statement for embedding everything again', async (name) => {
  expect(await readFile(new URL(`../${name}`, import.meta.url), 'utf8')).toContain(`\`${RE_EMBED_SQL}\``);
});
