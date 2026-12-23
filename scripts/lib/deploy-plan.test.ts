import { describe, expect, it } from 'vitest';
import { baselineOf, changesWorker, commitMessage, liveVersionOf, planDeploy, planLines, type DeployFacts } from './deploy-plan';

const LIVE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);

const facts = (over: Partial<DeployFacts> = {}): DeployFacts => ({
  head: HEAD,
  main: HEAD,
  dirty: [],
  baseline: { kind: 'commit', sha: LIVE },
  liveIsAncestor: true,
  changed: ['apps/web/src/server/app.ts'],
  ...over,
});

describe('liveVersionOf', () => {
  const deployment = (...versions: readonly unknown[]): unknown => ({ versions });

  it('reads the first deployment, the one serving traffic', () => {
    const response = { deployments: [deployment({ version_id: 'v2', percentage: 100 }), deployment({ version_id: 'v1', percentage: 100 })] };
    expect(liveVersionOf(response)).toEqual({ kind: 'version', id: 'v2' });
  });

  it('reports a traffic split instead of picking a version', () => {
    const response = { deployments: [deployment({ version_id: 'v2', percentage: 10 }, { version_id: 'v1', percentage: 90 })] };
    expect(liveVersionOf(response)).toEqual({ kind: 'split' });
  });

  it.each([
    null,
    'text',
    {},
    { deployments: 'x' },
    { deployments: [] },
    { deployments: [null] },
    { deployments: [{ versions: 'x' }] },
    { deployments: [deployment()] },
    { deployments: [deployment({ version_id: 3 })] },
  ])('is unreadable for %j', (response) => {
    expect(liveVersionOf(response)).toEqual({ kind: 'unreadable' });
  });
});

describe('baselineOf', () => {
  const version = (message: unknown): unknown => ({ annotations: { 'workers/message': message } });

  it('reads back what commitMessage wrote', () => {
    expect(commitMessage(LIVE)).toBe(`commit:${LIVE}`);
    expect(baselineOf(version(commitMessage(LIVE)))).toEqual({ kind: 'commit', sha: LIVE });
  });

  it.each([undefined, 3, 'Automatic deployment on upload.', 'commit:abc', `commit:${LIVE}0`, `x commit:${LIVE}`])('has no recorded commit for the message %j', (message) => {
    expect(baselineOf(version(message))).toEqual({ kind: 'unrecorded' });
  });

  it.each([null, {}, { annotations: null }])('has no recorded commit for the version %j', (response) => {
    expect(baselineOf(response)).toEqual({ kind: 'unrecorded' });
  });
});

describe('changesWorker', () => {
  it.each([
    'apps/web/src/server/app.ts',
    'apps/web/src/db/migrations/0001_x.sql',
    'apps/web/public/sw.js',
    'apps/web/cloudflare.config.ts',
    'apps/web/src/notes.md',
    'apps/web/src/latest.ts',
    'packages/ui/src/button/index.tsx',
    'packages/domain/src/trip.ts',
    'pnpm-lock.yaml',
    'package.json',
    'something-new/file.ts',
    'nested/docs/file.ts',
    'page.mdx',
    'apps/web/src/app.test.tsx.html',
  ])('counts %s', (path) => {
    expect(changesWorker(path)).toBe(true);
  });

  it.each([
    'docs/a.md',
    'specs/room.qnt',
    'plugins/bot-2ch-deploy/hooks/hook.ts',
    'tests/a.ts',
    'scripts/push-gate.ts',
    '.claude/skills/x/SKILL.md',
    '.claude-plugin/marketplace.json',
    '.agents/skills/x',
    '.github/workflows/ci.yml',
    '.husky/pre-push',
    'apps/web/test/workers/entry.ts',
    'README.md',
    'LICENSE',
    'mutator.accepted.json',
    'mutator.config.json',
    'apps/web/src/server/app.test.ts',
    'packages/ui/src/button/button.browser.test.tsx',
  ])('ignores %s', (path) => {
    expect(changesWorker(path)).toBe(false);
  });
});

describe('planDeploy', () => {
  it('holds a dirty checkout, whose build would not match the recorded commit', () => {
    expect(planDeploy(facts({ dirty: ['a.ts'] }))).toEqual({ kind: 'hold', reason: 'dirty' });
  });

  it('holds a checkout that is not at origin/main', () => {
    expect(planDeploy(facts({ main: LIVE }))).toEqual({ kind: 'hold', reason: 'not-main' });
  });

  it('holds while traffic is split', () => {
    expect(planDeploy(facts({ baseline: { kind: 'split' } }))).toEqual({ kind: 'hold', reason: 'split' });
  });

  it('deploys when the live version records no commit', () => {
    expect(planDeploy(facts({ baseline: { kind: 'unrecorded' } }))).toEqual({ kind: 'deploy-all', reason: 'unrecorded' });
  });

  it('deploys when the live commit is not in main', () => {
    expect(planDeploy(facts({ liveIsAncestor: false, changed: [] }))).toEqual({ kind: 'deploy-all', reason: 'not-in-main' });
  });

  it('skips when the live commit is HEAD', () => {
    expect(planDeploy(facts({ baseline: { kind: 'commit', sha: HEAD }, changed: [] }))).toEqual({ kind: 'skip', reason: 'same-commit' });
  });

  it('skips when nothing that changed reaches the Worker', () => {
    expect(planDeploy(facts({ changed: ['docs/a.md', 'README.md'] }))).toEqual({ kind: 'skip', reason: 'no-worker-change' });
  });

  it('deploys the paths that reach the Worker', () => {
    expect(planDeploy(facts({ changed: ['docs/a.md', 'apps/web/src/server/app.ts'] }))).toEqual({
      kind: 'deploy',
      live: LIVE,
      paths: ['apps/web/src/server/app.ts'],
      migrations: [],
      resyncPortal: false,
    });
  });

  it('names the migrations and asks for a portal resync', () => {
    const migration = 'apps/web/src/db/migrations/0017_x.sql';
    const paths = [migration, 'apps/web/src/db/seed.sql', 'apps/web/src/db/migrations/meta/_journal.json', 'apps/web/src/server/mcp/tools.ts'];
    expect(planDeploy(facts({ changed: paths }))).toEqual({ kind: 'deploy', live: LIVE, paths, migrations: [migration], resyncPortal: true });
  });

  it('asks for a portal resync when the domain package changes, since tool schemas read it', () => {
    expect(planDeploy(facts({ changed: ['packages/domain/src/limits.ts'] }))).toMatchObject({ resyncPortal: true });
  });
});

describe('planLines', () => {
  it.each([
    [{ kind: 'hold', reason: 'dirty' }, 'plan: hold (the checkout has uncommitted changes)'],
    [{ kind: 'hold', reason: 'not-main' }, 'plan: hold (HEAD is not origin/main)'],
    [{ kind: 'hold', reason: 'split' }, 'plan: hold (live traffic is split between versions)'],
    [{ kind: 'skip', reason: 'same-commit' }, 'plan: skip (HEAD is already live)'],
    [{ kind: 'skip', reason: 'no-worker-change' }, 'plan: skip (no change since the live commit reaches the Worker)'],
  ] as const)('prints %j on one line', (plan, line) => {
    expect(planLines(plan)).toEqual([line]);
  });

  it.each([
    ['unrecorded', 'plan: deploy (the live version records no commit)'],
    ['not-in-main', 'plan: deploy (the live commit is not in origin/main)'],
  ] as const)('asks for a resync when the diff is unknown: %s', (reason, line) => {
    expect(planLines({ kind: 'deploy-all', reason })).toEqual([line, 'portal: resync']);
  });

  it('lists what a deploy carries', () => {
    expect(planLines({ kind: 'deploy', live: LIVE, paths: ['x.sql', 'y.ts'], migrations: ['x.sql'], resyncPortal: true })).toEqual([
      `plan: deploy (2 changed file(s) since ${LIVE})`,
      '  x.sql',
      '  y.ts',
      'migration: x.sql',
      'portal: resync',
    ]);
  });

  it('leaves out the portal line when no client-visible file changed', () => {
    expect(planLines({ kind: 'deploy', live: LIVE, paths: ['y.ts'], migrations: [], resyncPortal: false })).toEqual([`plan: deploy (1 changed file(s) since ${LIVE})`, '  y.ts']);
  });
});
