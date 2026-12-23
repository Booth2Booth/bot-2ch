/** Controls, invisible and bidi characters, line separators and lone surrogates: what could fake or hide part of a log line. */
const UNPRINTABLE = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** A value from a request as one short piece of a log line; `…` marks a cut. */
export const logText = (text: string, maxChars: number): string => {
  const chars = Array.from(text.replace(UNPRINTABLE, ''));
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars).join('')}…`;
};
