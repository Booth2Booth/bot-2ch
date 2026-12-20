import type { EpochMillis } from './model';
import { dayjs } from './dayjs';

/**
 * `2026-12-21T00:04:05.006+09:00`: the instant as an RFC 3339 date-time in `timeZone`, to the millisecond.
 * The zone is applied on the whole second: dayjs' timezone plugin miscounts the offset of a pre-epoch instant with milliseconds.
 */
export const toRFC3339 = (epochMillis: EpochMillis, timeZone: string): string => {
  const instant = dayjs(epochMillis);
  return instant.startOf('second').tz(timeZone).add(instant.millisecond(), 'millisecond').format('YYYY-MM-DD[T]HH:mm:ss.SSSZ');
};
