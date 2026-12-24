// Reads what `cf d1 get` and `cf d1 insights` answer, and prints it without ids, names or values.

type Fields = { readonly [key: string]: unknown };

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;

const at = (value: unknown, key: string): unknown => (isFields(value) ? value[key] : undefined);

/** cf prints an endpoint's `result`; the envelope is read too, in case it does not. */
const listOf = (response: unknown): readonly unknown[] | undefined => {
  const list = Array.isArray(response) ? response : at(response, 'result');
  return Array.isArray(list) ? list : undefined;
};

const DAY_MS = 86_400_000;

export type DayWindow = { readonly day: string; readonly since: string; readonly until: string };

/** The last `count` UTC days, oldest first; the last one ends now. */
export const utcDays = (now: number, count: number): readonly DayWindow[] => {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return Array.from({ length: count }, (_, index) => {
    const start = today - (count - 1 - index) * DAY_MS;
    const since = new Date(start).toISOString();
    return { day: since.slice(0, 10), since, until: new Date(Math.min(start + DAY_MS, now)).toISOString() };
  });
};

export type RowUsage = { readonly rowsRead: number; readonly rowsWritten: number };

/** `cf d1 insights databases`: a database without usage in the window is not listed, nor is one past a full list of `limit`. */
export const databaseUsageOf = (response: unknown, databaseID: string, limit: number): RowUsage | undefined => {
  const list = listOf(response);
  if (list === undefined) return undefined;
  const found = list.find((row) => at(row, 'database_id') === databaseID);
  if (found === undefined) return list.length < limit ? { rowsRead: 0, rowsWritten: 0 } : undefined;
  const [rowsRead, rowsWritten] = [at(found, 'rows_read'), at(found, 'rows_written')];
  return typeof rowsRead === 'number' && typeof rowsWritten === 'number' ? { rowsRead, rowsWritten } : undefined;
};

export const isUnused = (days: readonly RowUsage[]): boolean => days.every(({ rowsRead, rowsWritten }) => rowsRead === 0 && rowsWritten === 0);

const RFC_3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const LONGEST_WINDOW_MS = 7 * DAY_MS;

/** `--since`, in UTC; undefined unless it is a time with its zone, in the last 7 days (the longest window cf takes). */
export const sinceOf = (text: string, now: number): string | undefined => {
  const time = RFC_3339.test(text) ? Date.parse(text) : Number.NaN;
  return time < now && time >= now - LONGEST_WINDOW_MS ? new Date(time).toISOString() : undefined;
};

/** `cf d1 get --fields file_size` */
export const fileSizeOf = (response: unknown): number | undefined => {
  const bytes = at(response, 'file_size') ?? at(at(response, 'result'), 'file_size');
  return typeof bytes === 'number' ? bytes : undefined;
};

export type Statement = { readonly sql: string; readonly runs: number; readonly rowsRead: number };

const SQL_CHARS = 200;
/** The name of a table in its place, kept; else a quoted text, or one the 4096-character limit cut before its end. */
const QUOTED = /(\b(?:from|join|into|update)\s+"[a-z_]+")|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/gi;
const ID = /\b(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32,}|[0-9A-HJKMNP-TV-Z]{26})\b/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

type Env = Readonly<Record<string, string | undefined>>;

const DEPLOYMENT_VALUE = /^(?:BOT2CH|CLOUDFLARE|ACCESS)_/;

/** For a statement, and for cf's own error text, which may name the account, the database or the profile. */
export const maskValues = (text: string, env: Env): string =>
  Object.entries(env)
    .filter(([name]) => DEPLOYMENT_VALUE.test(name))
    .flatMap(([, value]) => (value ?? '').split(',').map((part) => part.trim()))
    .filter((value) => value !== '')
    .toSorted((a, b) => b.length - a.length)
    .reduce((masked, value) => masked.replaceAll(value, '***'), text)
    .replaceAll(EMAIL, '***')
    .replaceAll(ID, '***');

/** Statements typed by hand can carry values, in either kind of quotes; the Worker's own bind theirs. */
const printableSQL = (query: string, env: Env): string => {
  const quoted = query.replaceAll(QUOTED, (text: string, table: string | undefined) => table ?? (text.startsWith('"') ? '"…"' : "'…'"));
  const line = maskValues(quoted, env).replaceAll(/\s+/g, ' ').trim();
  return line.length > SQL_CHARS ? `${line.slice(0, SQL_CHARS)}…` : line;
};

const statementOf = (row: unknown, env: Env): Statement | undefined => {
  const [query, runs, rowsRead] = [at(row, 'query'), at(row, 'executions'), at(row, 'rows_read')];
  return typeof query === 'string' && typeof runs === 'number' && typeof rowsRead === 'number' ? { sql: printableSQL(query, env), runs, rowsRead } : undefined;
};

/** `cf d1 insights queries` */
export const statementsOf = (response: unknown, env: Env): readonly Statement[] | undefined => {
  const rows = listOf(response);
  if (rows === undefined) return undefined;
  const statements = rows.map((row) => statementOf(row, env)).filter((row) => row !== undefined);
  return statements.length === rows.length ? statements : undefined;
};

export type UsageReport = {
  readonly bytes: number;
  readonly days: readonly (RowUsage & { readonly day: string })[];
  readonly statements: readonly Statement[];
  /** Where the statements start; the last 24 hours without it. */
  readonly since?: string | undefined;
};

const MIB = 1024 * 1024;

const cell = (value: number | string, width: number): string => (typeof value === 'number' ? value.toLocaleString('en-US') : value).padStart(width);

const rowsPerRun = ({ runs, rowsRead }: Statement): number | string => (runs === 0 ? '-' : Math.round(rowsRead / runs));

export const usageLines = ({ bytes, days, statements, since }: UsageReport): readonly string[] => [
  `size: ${(bytes / MIB).toFixed(1)} MiB`,
  '',
  `day (UTC) ${cell('rows read', 18)}${cell('rows written', 14)}`,
  ...days.map(({ day, rowsRead, rowsWritten }, index) => `${day}${cell(rowsRead, 18)}${cell(rowsWritten, 14)}${index === days.length - 1 ? '  (so far)' : ''}`),
  '',
  `top statements by rows read, ${since === undefined ? 'last 24 hours' : `since ${since}`} (sampled estimates)`,
  `${cell('rows read', 14)}${cell('runs', 10)}${cell('rows/run', 12)}  statement`,
  ...statements.map((row) => `${cell(row.rowsRead, 14)}${cell(row.runs, 10)}${cell(rowsPerRun(row), 12)}  ${row.sql}`),
];
