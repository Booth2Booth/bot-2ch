import type { Fragment } from './sql';

/** One statement of `cf d1 query --batch`, whose params are strings only. */
export type D1Statement = { readonly sql: string; readonly params: readonly string[] };

/** Numbers and NULL move into the SQL; the builders' SQL has no `?` but its placeholders. */
export const toD1Statement = ({ sql, binds }: Fragment): D1Statement => {
  const [first = '', ...rest] = sql.split('?');
  const placed = rest.map((text, index) => `${typeof binds[index] === 'string' ? '?' : String(binds[index] ?? 'NULL')}${text}`);
  return { sql: [first, ...placed].join(''), params: binds.filter((bind) => typeof bind === 'string') };
};

/** Groups kept whole, as many per batch as fit in `maxBytes` of JSON; a larger group is a batch of its own. */
export const toBatches = <T>(groups: readonly (readonly T[])[], maxBytes: number): readonly (readonly T[])[] =>
  groups.reduce<readonly (readonly T[])[]>((batches, group) => {
    const joined = [...(batches.at(-1) ?? []), ...group];
    return batches.length > 0 && new TextEncoder().encode(JSON.stringify(joined)).byteLength <= maxBytes ? [...batches.slice(0, -1), joined] : [...batches, group];
  }, []);
