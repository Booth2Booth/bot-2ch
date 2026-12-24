// Prints the size of the deployment's D1 database, the rows it read and wrote per day, and its heaviest statements.
// Read-only. Run: pnpm -s -w d1:usage [--since <RFC 3339 time>], with the deploy env file loaded. --since bounds the statements.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { databaseUsageOf, fileSizeOf, isUnused, maskValues, sinceOf, statementsOf, usageLines, utcDays } from './lib/d1-usage';

const DAYS = 7;
const TOP_STATEMENTS = 20;
const TOP_DATABASES = 100;

const fail = (message: string): never => {
  console.error(`d1 usage: ${message}`);
  process.exit(1);
};

const required = (name: string): string => {
  const value = process.env[name] ?? '';
  return value === '' ? fail(`${name} is not set. Load the deploy env file first.`) : value;
};

const now = Date.now();
const { values } = parseArgs({ options: { since: { type: 'string' } } });
const since = values.since === undefined ? undefined : (sinceOf(values.since, now) ?? fail('--since takes a time less than 7 days ago, such as 2026-03-01T05:30:00Z.'));

const profile = required('BOT2CH_CF_PROFILE');
const databaseID = required('BOT2CH_D1_ID');

const parseJSON = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** `label` stands for the call in errors: the arguments carry the database id. */
const cf = <T>(label: string, args: readonly string[], read: (response: unknown) => T | undefined): T => {
  const { status, stdout, stderr } = spawnSync('pnpm', ['-s', 'exec', 'cf', 'd1', ...args, '--profile', profile], { cwd: join(import.meta.dirname, '../apps/web'), encoding: 'utf8' });
  if (status !== 0) return fail(`cf d1 ${label} failed.\n${maskValues(stderr ?? '', process.env)}`);
  return read(parseJSON(stdout)) ?? fail(`cf d1 ${label} answered something this script cannot read.`);
};

const bytes = cf('get', ['get', databaseID, '--fields', 'file_size'], fileSizeOf);

const days = utcDays(now, DAYS).map(({ day, since: start, until }) => {
  const usage = cf('insights databases', ['insights', 'databases', '--order-by', 'rows_read', '--since', start, '--until', until, '--limit', String(TOP_DATABASES)], (response) =>
    databaseUsageOf(response, databaseID, TOP_DATABASES),
  );
  return { day, ...(usage === 'past the list' ? fail(`${day}: cf lists the ${TOP_DATABASES} databases that read the most rows, and this one is not among them.`) : usage) };
});

if (isUnused(days)) fail(`cf lists no usage of this database in the last ${DAYS} days. It was idle, or its usage is not out yet.`);

const statements = cf(
  'insights queries',
  ['insights', 'queries', '--order-by', 'rows_read', '--database-id', databaseID, '--limit', String(TOP_STATEMENTS), ...(since === undefined ? [] : ['--since', since])],
  (response) => statementsOf(response, process.env),
);

process.stdout.write(`${usageLines({ bytes, days, statements, since }).join('\n')}\n`);
