const isWide = (character: string): boolean => (character.codePointAt(0) ?? 0) >= 0x2e80;

const cellsOf = (character: string): number => (isWide(character) ? 2 : 1);

/** Keeps the start of `text` within `cells` (CJK counts 2) and ends with "…" when it had to cut. */
export const truncateLabel = (text: string, cells: number): string => {
  const characters = Array.from(text);
  if (characters.reduce((sum, character) => sum + cellsOf(character), 0) <= cells) return text;
  const kept = characters.reduce<{ readonly text: string; readonly used: number }>(
    (acc, character) => (acc.used + cellsOf(character) <= cells - 1 ? { text: acc.text + character, used: acc.used + cellsOf(character) } : { ...acc, used: cells }),
    { text: '', used: 0 },
  );
  return `${kept.text}…`;
};
