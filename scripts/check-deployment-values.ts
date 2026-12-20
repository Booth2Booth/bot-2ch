// Fails when a tracked file holds a deployment-specific value (design spec §14). Run: pnpm check:deployment-values
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { envFileValue, privateHostsOf, scanText } from './lib/deployment-values';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter((file) => file !== '')
  // A symlink's target is tracked and scanned on its own; reading the link fails on a directory.
  .filter((file) => !lstatSync(file).isSymbolicLink());

const mainCheckout = join(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim(), '..');
const deployEnv = join(mainCheckout, 'apps/web/.env.deploy.local');
// Only this key is read from the deploy env file; nothing else from it is loaded or printed.
const fromFile = existsSync(deployEnv) ? envFileValue(readFileSync(deployEnv, 'utf8'), 'BOT2CH_PRIVATE_HOSTS') : undefined;
const privateHosts = privateHostsOf(process.env['BOT2CH_PRIVATE_HOSTS'] ?? fromFile);
if (privateHosts.length === 0) console.warn("BOT2CH_PRIVATE_HOSTS is not set: the reference deployment's own hosts are not checked.");

const findings = tracked.flatMap((file) => scanText(file, readFileSync(file, 'utf8'), privateHosts));

for (const finding of findings) console.error(`${finding.file}:${finding.line}  ${finding.rule}  ${finding.match}`);

if (findings.length > 0) {
  console.error(`${findings.length} deployment-specific value(s) found. Move them to the BOT2CH_* environment variables, a secret or a placeholder.`);
  process.exit(1);
}
console.warn(`No deployment-specific values in ${tracked.length} tracked files.`);
