// Decides whether origin/main carries anything the live Worker does not have yet (.claude/skills/deploying-bot-2ch).
// A needless deploy is harmless and a wrongly skipped one leaves production stale, so whatever is unknown deploys.

type Fields = { readonly [key: string]: unknown };

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;

const at = (value: unknown, key: string): unknown => (isFields(value) ? value[key] : undefined);

const listAt = (value: unknown, key: string): readonly unknown[] => {
  const list = at(value, key);
  return Array.isArray(list) ? list : [];
};

export type LiveVersion = { readonly kind: 'version'; readonly id: string } | { readonly kind: 'split' } | { readonly kind: 'unreadable' };

/** `cf workers deployments list`: the first deployment is the one serving traffic. */
export const liveVersionOf = (response: unknown): LiveVersion => {
  const versions = listAt(listAt(response, 'deployments')[0], 'versions');
  if (versions.length > 1) return { kind: 'split' };
  const id = at(versions[0], 'version_id');
  return typeof id === 'string' ? { kind: 'version', id } : { kind: 'unreadable' };
};

export type Baseline = { readonly kind: 'commit'; readonly sha: string } | { readonly kind: 'unrecorded' } | { readonly kind: 'split' };

/** The `cf deploy --message` that lets the next plan find the live commit. */
export const commitMessage = (sha: string): string => `commit:${sha}`;

const COMMIT_MESSAGE = /^commit:([0-9a-f]{40})$/;

/** `cf workers versions get`: the commit the version was built from, when its deploy recorded one. */
export const baselineOf = (version: unknown): Baseline => {
  const message = at(at(version, 'annotations'), 'workers/message');
  const sha = typeof message === 'string' ? COMMIT_MESSAGE.exec(message)?.[1] : undefined;
  return sha === undefined ? { kind: 'unrecorded' } : { kind: 'commit', sha };
};

const OUTSIDE_WORKER_DIRS = ['docs/', 'specs/', 'plugins/', 'tests/', 'scripts/', '.claude/', '.claude-plugin/', '.agents/', '.github/', '.husky/', 'apps/web/test/'];
const OUTSIDE_WORKER_FILES: ReadonlySet<string> = new Set(['LICENSE', 'mutator.accepted.json', 'mutator.config.json']);
const ROOT_MARKDOWN = /^[^/]+\.md$/;
const TEST_FILE = /\.test\.tsx?$/;

/** Lists what cannot reach the Worker; a path nobody listed counts as a change. */
export const changesWorker = (path: string): boolean =>
  !OUTSIDE_WORKER_DIRS.some((dir) => path.startsWith(dir)) && !OUTSIDE_WORKER_FILES.has(path) && !ROOT_MARKDOWN.test(path) && !TEST_FILE.test(path);

const isMigration = (path: string): boolean => path.startsWith('apps/web/src/db/migrations/') && path.endsWith('.sql');

/** What MCP clients see: the tools, and the domain limits and schemas their inputs are built from. */
const isClientVisible = (path: string): boolean => path.startsWith('apps/web/src/server/mcp/') || path.startsWith('packages/domain/');

export type DeployFacts = {
  readonly head: string;
  readonly main: string;
  readonly dirty: readonly string[];
  readonly baseline: Baseline;
  /** Whether the live commit is an ancestor of HEAD; without that a diff would not describe what the deploy adds. */
  readonly liveIsAncestor: boolean;
  /** Paths changed from the live commit to HEAD. */
  readonly changed: readonly string[];
};

export type DeployPlan =
  | { readonly kind: 'hold'; readonly reason: 'dirty' | 'not-main' | 'split' }
  | { readonly kind: 'skip'; readonly reason: 'same-commit' | 'no-worker-change' }
  | { readonly kind: 'deploy-all'; readonly reason: 'unrecorded' | 'not-in-main' }
  | { readonly kind: 'deploy'; readonly live: string; readonly paths: readonly string[]; readonly migrations: readonly string[]; readonly resyncPortal: boolean };

export const planDeploy = ({ head, main, dirty, baseline, liveIsAncestor, changed }: DeployFacts): DeployPlan => {
  if (dirty.length > 0) return { kind: 'hold', reason: 'dirty' };
  if (head !== main) return { kind: 'hold', reason: 'not-main' };
  if (baseline.kind === 'split') return { kind: 'hold', reason: 'split' };
  if (baseline.kind === 'unrecorded') return { kind: 'deploy-all', reason: 'unrecorded' };
  if (baseline.sha === head) return { kind: 'skip', reason: 'same-commit' };
  if (!liveIsAncestor) return { kind: 'deploy-all', reason: 'not-in-main' };
  const paths = changed.filter(changesWorker);
  if (paths.length === 0) return { kind: 'skip', reason: 'no-worker-change' };
  return { kind: 'deploy', live: baseline.sha, paths, migrations: paths.filter(isMigration), resyncPortal: paths.some(isClientVisible) };
};

const REASONS = {
  dirty: 'the checkout has uncommitted changes',
  'not-main': 'HEAD is not origin/main',
  split: 'live traffic is split between versions',
  'same-commit': 'HEAD is already live',
  'no-worker-change': 'no change since the live commit reaches the Worker',
  unrecorded: 'the live version records no commit',
  'not-in-main': 'the live commit is not in origin/main',
} as const;

const RESYNC = 'portal: resync';

/** The plan as printed: the verdict first, then what the deploy carries. */
export const planLines = (plan: DeployPlan): readonly string[] => {
  if (plan.kind === 'deploy-all') return [`plan: deploy (${REASONS[plan.reason]})`, RESYNC];
  if (plan.kind !== 'deploy') return [`plan: ${plan.kind} (${REASONS[plan.reason]})`];
  return [
    `plan: deploy (${plan.paths.length} changed file(s) since ${plan.live})`,
    ...plan.paths.map((path) => `  ${path}`),
    ...plan.migrations.map((path) => `migration: ${path}`),
    ...(plan.resyncPortal ? [RESYNC] : []),
  ];
};
