import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');
const migrations = globSync('apps/web/src/db/migrations/*.sql', { cwd: ROOT }).toSorted();

/** What the update steps grep for to hold a migration back until the new code is live. */
const MARKER = '-- Apply after the deploy';

describe('migrations applied after the deploy', () => {
  it('say so at the start of the file, in the text the update steps look for', () => {
    const mentions = migrations.filter((path) => /\bafter the deploy\b/i.test(read(path)));

    expect(mentions.length).toBeGreaterThan(0);
    expect(mentions.filter((path) => !read(path).startsWith(MARKER))).toEqual([]);
  });

  it.each(['0021_canonical_principals.sql', '0029_fts_detail_none.sql'])('%s keeps its marker', (name) => {
    expect(read(`apps/web/src/db/migrations/${name}`).startsWith(MARKER)).toBe(true);
  });

  it.each(['docs/deploy.md', '.claude/skills/deploying-bot-2ch/references/pending-migrations.md'])('%s holds them back by that text', (path) => {
    expect(read(path)).toContain(`grep -L '^${MARKER}' src/db/migrations/*.sql`);
  });
});
