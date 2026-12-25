import { removeInvisibleWithinLines } from '../invisible-characters';

/** NFKC sorts a run of marks in quadratic time, and a body may be 1 MiB of them. 30 is the limit of the Unicode stream-safe format. */
const MARKS_PAST_LIMIT = /(?<=[\p{M}\uff9e\uff9f]{30})[\p{M}\uff9e\uff9f]+/gu;

/** Upper and lower case, and full and half width, read the same. What cannot be seen is left out, as it is from the words of a rule. */
export const fold = (text: string): string => removeInvisibleWithinLines(text).replace(MARKS_PAST_LIMIT, '').normalize('NFKC').toLowerCase();
