const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const formatInstant = (iso: string): string => {
  const [, date, time, offset] = INSTANT.exec(iso) ?? [];
  return `${date} ${time} ${offset === 'Z' ? '+00:00' : offset}`;
};

export const formatRange = (isos: readonly string[]): string => {
  const sorted = isos.toSorted((a, b) => Date.parse(a) - Date.parse(b));
  const first = formatInstant(sorted[0] ?? '');
  const last = formatInstant(sorted.at(-1) ?? '');
  return first === last ? first : `${first}–${last}`;
};
