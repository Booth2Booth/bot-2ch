const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const formatInstant = (iso: string): string => {
  const match = INSTANT.exec(iso);
  if (match === null) return iso;
  const [, date, time, offset] = match;
  return `${date} ${time} ${offset === 'Z' ? '+00:00' : offset}`;
};

export const formatRange = (isos: readonly string[]): string => {
  const sorted = isos.toSorted((a, b) => Date.parse(a) - Date.parse(b));
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first === undefined || last === undefined) return '';
  return first === last ? formatInstant(first) : `${formatInstant(first)}–${formatInstant(last)}`;
};
