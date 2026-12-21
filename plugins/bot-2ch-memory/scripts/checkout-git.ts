import { isOtherLiveBranch, isSHA, type Checkout, type View } from './checkout.ts';
import { gitOutput, makeRunGit, type GitIO, type GitOutcome, type RunGit } from './project.ts';
import { err, ok, type Result } from './result.ts';

type Heads = { readonly current: string; readonly live: ReadonlySet<string> };

const ALL: View = { kind: 'all' };

const HEAD_ARGS = ['rev-parse', '--short', 'HEAD'];
// Exit 1 is a detached HEAD; unlike branch --show-current, it works before git 2.22.
const BRANCH_ARGS = ['symbolic-ref', '-q', '--short', 'HEAD'];
const HEADS_ARGS = ['for-each-ref', '--format=%(HEAD)%(refname:short)', 'refs/heads'];
const SHALLOW_ARGS = ['rev-parse', '--is-shallow-repository'];

const shaOf = (outcome: GitOutcome): string | null => {
  if (!outcome.ok || outcome.value.exitCode !== 0) return null;
  const sha = outcome.value.stdout.trim();
  return isSHA(sha) ? sha : null;
};

/** The turn's checkout for its footer; null when git cannot answer in time, so the footer stays as it was. */
export const readCheckout = async (io: GitIO, cwd: string, timeoutMS: number): Promise<Checkout | null> => {
  if (timeoutMS <= 0) return null;
  const runGit = makeRunGit(io, io.now() + timeoutMS);
  const sha = shaOf(await runGit(cwd, HEAD_ARGS));
  if (sha === null) return null;
  const branch = gitOutput(BRANCH_ARGS, await runGit(cwd, BRANCH_ARGS));
  return branch.ok ? { branch: branch.value, sha } : null;
};

// gitOutput trims the output, so the first line may have lost the space that marks a branch as not current.
const headsOf = (listing: string): Heads | null => {
  const lines = listing.split('\n');
  const current = lines.find((line) => line.startsWith('*'))?.slice(1);
  return current === undefined ? null : { current, live: new Set(lines.map((line) => line.replace(/^[* ]/, ''))) };
};

const readHeads = async (runGit: RunGit, root: string): Promise<Heads | null> => {
  const listing = gitOutput(HEADS_ARGS, await runGit(root, HEADS_ARGS));
  return listing.ok && listing.value !== null ? headsOf(listing.value) : null;
};

// Exit 0 is an ancestor and 1 is not; any other exit (128: a sha this clone does not have) is no answer.
const ancestry = (outcome: GitOutcome): Result<boolean, null> => {
  if (!outcome.ok) return err(null);
  if (outcome.value.exitCode === 0) return ok(true);
  return outcome.value.exitCode === 1 ? ok(false) : err(null);
};

// A shallow clone lacks the history that tells whether a post is merged.
const isShallow = async (runGit: RunGit, root: string): Promise<Result<boolean, null>> => {
  const answer = gitOutput(SHALLOW_ARGS, await runGit(root, SHALLOW_ARGS));
  return answer.ok ? ok(answer.value === 'true') : err(null);
};

// One sha at a time on the shared deadline; null as soon as one check cannot run.
const readAncestors = async (runGit: RunGit, root: string, shas: readonly string[]): Promise<ReadonlySet<string> | null> => {
  const [first, ...rest] = shas;
  if (first === undefined) return new Set();
  const answer = ancestry(await runGit(root, ['merge-base', '--is-ancestor', first, 'HEAD']));
  if (!answer.ok) return null;
  const others = await readAncestors(runGit, root, rest);
  return others === null || !answer.value ? others : new Set([first, ...others]);
};

/** What the checkout at root sees of the posts' checkouts; everything when HEAD is detached, the clone is shallow, or git cannot answer in time. */
export const readView = async (io: GitIO, root: string, checkouts: readonly Checkout[], timeoutMS: number): Promise<View> => {
  if (timeoutMS <= 0 || checkouts.every((checkout) => checkout.branch === null)) return ALL;
  const runGit = makeRunGit(io, io.now() + timeoutMS);
  const shallow = await isShallow(runGit, root);
  if (!shallow.ok || shallow.value) return ALL;
  const heads = await readHeads(runGit, root);
  if (heads === null) return ALL;
  const shas = [...new Set(checkouts.filter((checkout) => isOtherLiveBranch(checkout, heads.current, heads.live)).map((checkout) => checkout.sha))];
  const ancestors = await readAncestors(runGit, root, shas);
  return ancestors === null ? ALL : { kind: 'scoped', ...heads, isAncestor: (sha) => ancestors.has(sha) };
};
