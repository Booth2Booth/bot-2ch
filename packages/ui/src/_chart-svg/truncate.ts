// Widths in tenths of a cell; a cell is half of a CJK glyph. Latin text is proportional, so letters differ.
const NARROW = new Set(Array.from("iljI.,:;'!|` "));
const WIDE = new Set(Array.from('mwMW@%'));
// Measured in Chromium with the system fonts, rounded up: fonts differ per OS.
const WIDE_SMALL = new Set(Array.from('ŵφωжмфшщыюљњ'));
const A_LITTLE_OVER = new Set(Array.from('ÆŴẀẂẄΜΦΨЉЊЖМФШЩЫЮ'));
const FULL_WIDTH = new Set(Array.from('—―‥…※‼⁇⁈⁉©®¼½¾æœ₩™'));
const WIDEST = new Set(Array.from('Ⅷ‰‱'));

const isWithin = (code: number, first: number, last: number): boolean => code >= first && code <= last;
const isCapital = (character: string): boolean => character >= 'A' && character <= 'Z';
// Below U+2300 are the digits and ©, which Unicode also calls emoji but which are drawn as text.
const isEmoji = (character: string, code: number): boolean => (code >= 0x2300 && /\p{Emoji}/u.test(character)) || 'ℹ↩↪'.includes(character);

/** Œ, letterlike symbols, number forms and long arrows are wider than a CJK glyph. */
const isExtraWide = (code: number): boolean => code === 0x0152 || isWithin(code, 0x2100, 0x218f) || isWithin(code, 0x27f0, 0x27ff);
/** Arrows, math, enclosed, box and other symbols, and everything from CJK up. */
const isTwoCells = (code: number): boolean => isWithin(code, 0x2100, 0x2bff) || code >= 0x2e80;

type Rule = readonly [applies: (character: string, code: number) => boolean, tenths: number];

// The first rule that applies wins.
const RULES: readonly Rule[] = [
  [(character) => WIDEST.has(character), 28],
  // The selector that turns a symbol into an emoji; alone it draws nothing.
  [(character) => character === '\ufe0f', 5],
  [isEmoji, 25],
  [(character) => FULL_WIDTH.has(character), 20],
  [(_, code) => isExtraWide(code), 24],
  [(character) => A_LITTLE_OVER.has(character), 21],
  [(_, code) => isTwoCells(code), 20],
  [(character) => WIDE.has(character) || WIDE_SMALL.has(character), 18],
  [(character) => NARROW.has(character), 5],
  [isCapital, 14],
  [(character) => /[\p{Lu}\p{Lt}]/u.test(character), 16],
  [(character) => character === '&', 15],
  [(_, code) => isWithin(code, 0x0370, 0x052f), 14],
];

const tenthsOf = (character: string): number => {
  const code = character.codePointAt(0) ?? 0;
  return RULES.find(([applies]) => applies(character, code))?.[1] ?? 12;
};

const SEGMENTER = new Intl.Segmenter('ja', { granularity: 'grapheme' });
const KEYCAP = /^[0-9#*]\ufe0f?\u20e3$/;
// Marks and joiners, which are drawn onto the character before them.
const UNSPACED = /[\p{Mn}\p{Me}\u200c\u200d]/u;

/** What a reader sees as one character: an emoji sequence, or a letter with its marks. Cutting inside one changes it. */
export const clustersOf = (text: string): readonly string[] => Array.from(SEGMENTER.segment(text), ({ segment }) => segment);

const isEmojiSequence = (cluster: string, first: string): boolean => {
  const code = first.codePointAt(0) ?? 0;
  return isEmoji(first, code) || KEYCAP.test(cluster) || (code > 0x7f && cluster.includes('\ufe0f') && /\p{Emoji}/u.test(first));
};

const tenthsOfCluster = (cluster: string): number => {
  const [first = '', ...rest] = Array.from(cluster);
  if (rest.length === 0) return tenthsOf(first);
  // A sequence is one picture, however many emoji it is made of.
  if (isEmojiSequence(cluster, first)) return 25;
  return rest.filter((character) => !UNSPACED.test(character)).reduce((sum, character) => sum + tenthsOf(character), tenthsOf(first));
};

/** How many cells `text` takes up. */
export const cellsOf = (text: string): number => clustersOf(text).reduce((sum, cluster) => sum + tenthsOfCluster(cluster), 0) / 10;

/** Keeps the start of `text` within `cells` (CJK counts 2, other characters by their drawn width) and ends with "…" when it had to cut. */
export const truncateLabel = (text: string, cells: number): string => {
  if (cellsOf(text) <= cells) return text;
  // Japanese fonts draw "…" full width, so it takes two cells.
  const budget = (cells - 2) * 10;
  const kept = clustersOf(text).reduce<{ readonly text: string; readonly used: number }>(
    (acc, cluster) => (acc.used + tenthsOfCluster(cluster) <= budget ? { text: acc.text + cluster, used: acc.used + tenthsOfCluster(cluster) } : { ...acc, used: budget + 1 }),
    { text: '', used: 0 },
  );
  return `${kept.text}…`;
};
