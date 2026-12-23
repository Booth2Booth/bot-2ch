// C0, DEL and C1 (Cc), the bidirectional controls, and LS / PS: what a terminal obeys instead of showing.
const CONTROLS = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu;

export const stripControls = (text: string): string => text.replace(CONTROLS, '');

/** Text someone else wrote, as one line that shows and does nothing more, cut to limit characters. */
export const terminalText = (text: string, limit: number): string => {
  const chars = Array.from(stripControls(text));
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : chars.join('');
};
