// Prints the size of the deployment's D1 database, the rows it read and wrote per day, and its heaviest statements.
// Read-only. Run: pnpm -s -w d1:usage, with the deploy env file loaded.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { databaseUsageOf, fileSizeOf, maskValues, statementsOf, usageLines, utcDays } from './lib/d1-usage';

const DAYS = 7;
const TOP_STATEMENTS = 20;

const fail = (message: string): never => {
  console.error(`d1 usage: ${message}`);
  process.exit(1);
};

const required = (name: string): string => {
  const value = process.env[name] ?? '';
  return value === '' ? fail(`${name} is not set. Load the deploy env file first.`) : value;
};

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

const days = utcDays(Date.now(), DAYS).map(({ day, since, until }) => ({
  day,
  ...cf('insights databases', ['insights', 'databases', '--order-by', 'rows_read', '--since', since, '--until', until, '--limit', '100'], (response) => databaseUsageOf(response, databaseID)),
}));

const statements = cf('insights queries', ['insights', 'queries', '--order-by', 'rows_read', '--database-id', databaseID, '--limit', String(TOP_STATEMENTS)], statementsOf);

process.stdout.write(`${usageLines({ bytes, days, statements }).join('\n')}\n`);
