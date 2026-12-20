const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const formatInstant = (iso: string): string => {
  const match = INSTANT.exec(iso);
  if (match === null) return iso;
  const [, date, time, offset] = match;
  return `${date} ${time} ${offset === 'Z' ? '+00:00' : offset}`;
};

export const formatRange = (isos: readonly string[]): string => {
  const [head, ...rest] = isos;
  if (head === undefined) return '';
  const earliest = rest.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a), head);
  const latest = rest.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a), head);
  return earliest === latest ? formatInstant(earliest) : `${formatInstant(earliest)}–${formatInstant(latest)}`;
};
