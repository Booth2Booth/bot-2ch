// Shortens old memory posts: the command list and the task notifications go. Load the deploy env file first.
//   pnpm -F @bot-2ch/web compact:memory                    count only (read-only)
//   pnpm -F @bot-2ch/web compact:memory --apply <new file> save the old bodies there, then rewrite the posts
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { bodyRewriteSQL, type BodyRewrite } from '../src/server/repositories/body-rewrite-sql';
import { fragment, type Fragment } from '../src/server/repositories/sql';
import { compactMemoryPost, type InlinePost } from '../src/server/services/post/compact-memory';
import { toBatches, toD1Statement, type D1Statement } from '../src/server/repositories/d1-batch';

const PAGE = 300;
// One argument of a process holds the batch; macOS allows 1 MiB for all of them.
const BATCH_BYTES = 200_000;

const fail = (message: string): never => {
  console.error(`compact memory: ${message}`);
  process.exit(1);
};

const env = (name: string): string => process.env[name] ?? fail(`${name} is not set. Load the deploy env file first.`);
const databaseID = env('BOT2CH_D1_ID');
const profile = env('BOT2CH_CF_PROFILE');

const cf = (...args: readonly string[]): string => {
  const { status, stdout, stderr } = spawnSync('pnpm', ['-s', 'exec', 'cf', 'd1', ...args, '--profile', profile], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return status === 0 ? stdout : fail(`cf d1 ${args[0] ?? ''} failed.\n${stderr}`);
};

const answers = z.array(z.object({ success: z.literal(true), results: z.array(z.unknown()) }));

const query = (statements: readonly D1Statement[]): readonly (readonly unknown[])[] =>
  answers.parse(JSON.parse(cf('query', databaseID, '--batch', JSON.stringify(statements)))).map(({ results }) => results);

const pages = z.array(z.object({ seq: z.number(), body: z.string() }));

const pageSQL = (after: number): Fragment =>
  fragment(
    `SELECT p.seq, p.body_inline AS body FROM posts p JOIN threads t ON t.id = p.thread_id
  WHERE t.board_slug = ? AND p.seq > ? AND p.body_inline IS NOT NULL ORDER BY p.seq LIMIT ${PAGE}`,
    'agent-memory',
    after,
  );

const memoryPosts = function* (): Generator<InlinePost> {
  let after = 0;
  while (true) {
    const page = pages.parse(query([toD1Statement(pageSQL(after))])[0]);
    yield* page;
    const last = page.at(-1);
    if (last === undefined || page.length < PAGE) return;
    after = last.seq;
  }
};

const rewriteOf = (post: InlinePost): readonly BodyRewrite[] =>
  compactMemoryPost(post).match(
    (rewrite) => (rewrite === null ? [] : [rewrite]),
    (error) => {
      console.error(`skipped seq ${post.seq}: ${error.message}`);
      return [];
    },
  );

const print = (line: string): void => void process.stdout.write(`${line}\n`);

const megabytes = (bodies: readonly string[]): string => `${(bodies.reduce((sum, body) => sum + Buffer.byteLength(body), 0) / 1e6).toFixed(2)} MB`;

const posts = Array.from(memoryPosts());
const rewrites = posts.flatMap(rewriteOf);
const shorter = new Map(rewrites.map(({ seq, body }) => [seq, body]));
print(`${posts.length} memory posts, ${rewrites.length} to rewrite`);
print(`bodies: ${megabytes(posts.map(({ body }) => body))} -> ${megabytes(posts.map(({ seq, body }) => shorter.get(seq) ?? body))}`);

const apply = (backup: string): void => {
  const changed = posts.filter(({ seq }) => shorter.has(seq));
  writeFileSync(backup, JSON.stringify(changed), { flag: 'wx', mode: 0o600 });
  print(`saved ${changed.length} old bodies`);
  print(`bookmark: ${cf('time-travel', 'get-bookmark', databaseID).trim()}`);
  const batches = toBatches(
    rewrites.map((rewrite) => bodyRewriteSQL(rewrite).map(toD1Statement)),
    BATCH_BYTES,
  );
  for (const [index, batch] of batches.entries()) {
    query(batch);
    print(`batch ${index + 1}/${batches.length}`);
  }
};

const [, , flag, backup]: readonly (string | undefined)[] = process.argv;
if (flag !== '--apply') print('Nothing was written. Add --apply <new file> to rewrite them.');
else if (backup === undefined || !backup.startsWith('/')) fail('--apply needs an absolute path of a new file for the old bodies.');
else if (rewrites.length > 0) apply(backup);
