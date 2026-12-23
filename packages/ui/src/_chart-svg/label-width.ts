// What LINE Seed JP, the app's font, draws at 12px, rounded up. A fallback font may differ:
// system-ui draws "1" 2 wider, and sizing for that would move plots whose labels fit today.
const WIDTHS: ReadonlyMap<string, number> = new Map([
  ['0', 8.71],
  ['1', 5.6],
  ['2', 8.02],
  ['3', 8.04],
  ['4', 8.6],
  ['5', 8.04],
  ['6', 7.93],
  ['7', 7.75],
  ['8', 8.35],
  ['9', 7.91],
  [',', 3.52],
  ['.', 3.52],
  ['−', 12],
  ['-', 6.07],
  ['+', 7.82],
  ['e', 7],
  ['K', 8.83],
  ['M', 11.83],
  ['B', 8.52],
  ['T', 8.29],
]);
const WIDEST = 12;

/** How wide a tick label is drawn. */
export const labelWidth = (label: string): number => Array.from(label).reduce((sum, character) => sum + (WIDTHS.get(character) ?? WIDEST), 0);
