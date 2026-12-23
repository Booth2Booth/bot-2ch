import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { parseRanges } from '../src/server/services/og-image/slices.ts';

// Which code points each LINE Seed JP Bold slice has a glyph for. Fontsource's unicode.json also lists many it lacks,
// and satori draws those as empty boxes. After a font upgrade: pnpm -C apps/web og-fonts:coverage

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const fontRoot = join(appRoot, 'node_modules/@fontsource/line-seed-jp');
const COVERAGE_FILE = join(appRoot, 'src/server/repositories/og-font-coverage.json');

const WOFF_HEADER_BYTES = 44;
const WOFF_ENTRY_BYTES = 20;

const indexes = (length: number): readonly number[] => Array.from({ length }, (_, index) => index);

/** One table of a WOFF 1.0 file, inflated when it is stored compressed. */
const tableOf = (woff: Buffer, tag: string): Buffer => {
  const entry = indexes(woff.readUInt16BE(12))
    .map((index) => WOFF_HEADER_BYTES + index * WOFF_ENTRY_BYTES)
    .find((at) => woff.toString('latin1', at, at + 4) === tag);
  if (entry === undefined) throw new Error(`no ${tag} table`);
  const [offset, stored, original] = [woff.readUInt32BE(entry + 4), woff.readUInt32BE(entry + 8), woff.readUInt32BE(entry + 12)];
  const raw = woff.subarray(offset, offset + stored);
  return stored < original ? inflateSync(raw) : raw;
};

const glyphInSegment = (table: Buffer, rangeAt: number, delta: number, code: number, start: number): number => {
  const rangeOffset = table.readUInt16BE(rangeAt);
  if (rangeOffset === 0) return (code + delta) & 0xffff;
  const glyph = table.readUInt16BE(rangeAt + rangeOffset + (code - start) * 2);
  return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
};

/** cmap format 4: segments of the Basic Multilingual Plane. The closing 0xFFFF segment maps nothing. */
const segmentCodes = (table: Buffer, at: number): readonly number[] => {
  const segments = table.readUInt16BE(at + 6) / 2;
  return indexes(segments).flatMap((index) => {
    const end = table.readUInt16BE(at + 14 + index * 2);
    const start = table.readUInt16BE(at + 16 + (segments + index) * 2);
    const delta = table.readUInt16BE(at + 16 + (segments * 2 + index) * 2);
    const rangeAt = at + 16 + (segments * 3 + index) * 2;
    return indexes(end - start + 1)
      .map((step) => start + step)
      .filter((code) => code !== 0xffff && glyphInSegment(table, rangeAt, delta, code, start) !== 0);
  });
};

/** cmap format 12: groups over every plane. */
const groupCodes = (table: Buffer, at: number): readonly number[] =>
  indexes(table.readUInt32BE(at + 12)).flatMap((index) => {
    const group = at + 16 + index * 12;
    const [start, end, glyph] = [table.readUInt32BE(group), table.readUInt32BE(group + 4), table.readUInt32BE(group + 8)];
    return indexes(end - start + 1)
      .filter((step) => glyph + step !== 0)
      .map((step) => start + step);
  });

const subtableCodes = (table: Buffer, at: number): readonly number[] => {
  const format = table.readUInt16BE(at);
  if (format === 4) return segmentCodes(table, at);
  return format === 12 ? groupCodes(table, at) : [];
};

const codePointsOf = (woff: Buffer): readonly number[] => {
  const table = tableOf(woff, 'cmap');
  const codes = indexes(table.readUInt16BE(2)).flatMap((index) => subtableCodes(table, table.readUInt32BE(8 + index * 8)));
  return [...new Set(codes)].toSorted((a, b) => a - b);
};

const hex = (code: number): string => code.toString(16);

/** `U+` range text, the notation of CSS unicode-range. */
const rangeText = (codes: readonly number[]): string => {
  const present = new Set(codes);
  const starts = codes.filter((code) => !present.has(code - 1));
  const ends = codes.filter((code) => !present.has(code + 1));
  return starts
    .map((start, index) => ({ start, end: ends[index] ?? start }))
    .map(({ start, end }) => (start === end ? `U+${hex(start)}` : `U+${hex(start)}-${hex(end)}`))
    .join(',');
};

/** `[12]` and `latin` in unicode.json are the files `-12-` and `-latin-`. */
const idOf = (key: string): string => key.replaceAll(/[[\]]/g, '');

/** Only the code points a slice is meant for: every slice also carries a space, `!` and `"`. */
const coverageOf = (id: string, claimed: string): string => {
  const ranges = parseRanges(claimed);
  const codes = codePointsOf(readFileSync(join(fontRoot, `files/line-seed-jp-${id}-700-normal.woff`)));
  return rangeText(codes.filter((code) => ranges.some(([start, end]) => start <= code && code <= end)));
};

export const readFontCoverage = (): Readonly<Record<string, string>> => {
  const claimed = JSON.parse(readFileSync(join(fontRoot, 'unicode.json'), 'utf8')) as Readonly<Record<string, string>>;
  return Object.fromEntries(
    Object.entries(claimed)
      .map(([key, ranges]) => [idOf(key), coverageOf(idOf(key), ranges)] as const)
      .filter(([, covered]) => covered !== ''),
  );
};

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(COVERAGE_FILE, `${JSON.stringify(readFontCoverage(), null, 2)}\n`);
