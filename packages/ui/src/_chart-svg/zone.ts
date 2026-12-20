// A formatter per zone is built once: constructing Intl.DateTimeFormat dominates the cost of a chart.
const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterFor = (timeZone: string): Intl.DateTimeFormat => {
  const cached = formatters.get(timeZone);
  if (cached !== undefined) return cached;
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  formatters.set(timeZone, made);
  return made;
};

const partNumber = (parts: readonly Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((part) => part.type === type)?.value ?? 0);

/** Offset of `timeZone` from UTC at `instant`, in ms. Pure: reads no clock and no local zone. */
export const zoneOffsetMs = (timeZone: string, instant: number): number => {
  const whole = Math.floor(instant / 1000) * 1000;
  const parts = formatterFor(timeZone).formatToParts(whole);
  const wall = Date.UTC(partNumber(parts, 'year'), partNumber(parts, 'month') - 1, partNumber(parts, 'day'), partNumber(parts, 'hour'), partNumber(parts, 'minute'), partNumber(parts, 'second'));
  return wall - whole;
};

// Shifted-UTC axes fold or skip an hour at a DST transition; fine for Asia/Tokyo, which has none.
/** The instant whose UTC fields read as the wall-clock time of `timeZone`. */
export const shiftToZone = (timeZone: string, instant: number): number => instant + zoneOffsetMs(timeZone, instant);

const pad = (value: number): string => String(value).padStart(2, '0');

/** `YYYY-MM-DD HH:mm` in `timeZone`. */
export const formatZoned = (timeZone: string, instant: number): string => {
  const shifted = new Date(shiftToZone(timeZone, instant));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
};
