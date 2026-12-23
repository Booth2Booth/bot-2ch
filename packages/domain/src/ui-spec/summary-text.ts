const SUMMARY_CHARS = 200;

/** The first 200 code points of a text, ended with … when some were cut. */
export const shortenSummary = (text: string): string => {
  const chars = Array.from(text);
  return chars.length > SUMMARY_CHARS ? `${chars.slice(0, SUMMARY_CHARS).join('')}…` : text;
};
