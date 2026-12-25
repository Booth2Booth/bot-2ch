// Prints whether HEAD (which must be origin/main) needs a deploy, compared with the commit the live Worker records.
// Read-only. Run: pnpm -s -w deploy:plan, with the deploy env file loaded. DEPLOY_PLAN_LIVE=<sha> replaces the Cloudflare lookup.
import { execFileSync, spawnSync } from 'node:child_process';
import { baselineOf, commitMessage, liveVersionOf, planDeploy, planLines, type Baseline } from './lib/deploy-plan';

const WORKER = 'booth2booth-bot-2ch';

const fail = (message: string): never => {
  console.error(`deploy plan: ${message}`);
  process.exit(1);
};

const git = (...args: readonly string[]): string => execFileSync('git', args, { encoding: 'utf8' });
const paths = (output: string): readonly string[] => output.split('\0').filter((path) => path !== '');

const cf = (...args: readonly string[]): unknown => {
  const profile = process.env['BOT2CH_CF_PROFILE'] ?? '';
  if (profile === '') return fail('BOT2CH_CF_PROFILE is not set. Load the deploy env file first.');
  const { status, stdout, stderr } = spawnSync('pnpm', ['-s', 'exec', 'cf', 'workers', ...args, '--worker', WORKER, '--profile', profile], { cwd: 'apps/web', encoding: 'utf8' });
  if (status !== 0) return fail(`cf workers ${args.join(' ')} failed.\n${stderr}`);
  return JSON.parse(stdout);
};

const liveBaseline = (): Baseline => {
  const live = liveVersionOf(cf('deployments', 'list'));
  if (live.kind === 'split') return live;
  if (live.kind === 'unreadable') return fail('cf workers deployments list named no live version.');
  return baselineOf(cf('versions', 'get', live.id));
};

process.chdir(git('rev-parse', '--show-toplevel').trim());
git('fetch', '--quiet', 'origin', 'main');

const override = process.env['DEPLOY_PLAN_LIVE'];
const baseline = override === undefined ? liveBaseline() : baselineOf({ annotations: { 'workers/message': commitMessage(override) } });
const liveIsAncestor = baseline.kind === 'commit' && spawnSync('git', ['merge-base', '--is-ancestor', baseline.sha, 'HEAD'], { stdio: 'ignore' }).status === 0;

const plan = planDeploy({
  head: git('rev-parse', 'HEAD').trim(),
  main: git('rev-parse', 'origin/main').trim(),
  dirty: paths(git('status', '--porcelain', '-z')),
  baseline,
  liveIsAncestor,
  // --no-renames lists both ends of a move, so a file that leaves the Worker still counts.
  changed: baseline.kind === 'commit' && liveIsAncestor ? paths(git('diff', '--name-only', '--no-renames', '-z', baseline.sha, 'HEAD')) : [],
});

process.stdout.write(`${planLines(plan).join('\n')}\n`);
if (plan.kind === 'hold') process.exitCode = 1;
