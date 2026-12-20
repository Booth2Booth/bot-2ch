import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

// The plugins are extended here once, at import; callers always pass the instant (never `dayjs()` for "now").
dayjs.extend(utc);
dayjs.extend(timezone);

export { dayjs };
