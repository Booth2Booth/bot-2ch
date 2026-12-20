// CommonMark decodes backslash escapes and character references in a fence's info string.
// Named references stay as written: none of them decodes to `u` or `i`, so they never spell `ui`.
const REFERENCE = /\\([!-/:-@[-`{-~])|&#(?:([0-9]{1,7})|[xX]([0-9a-fA-F]{1,6}));/g;

const isScalarValue = (code: number): boolean => code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);

const fromReference = (code: number): string => (isScalarValue(code) ? String.fromCodePoint(code) : '\uFFFD');

const decodeOne = (_match: string, escaped: string | undefined, decimal: string | undefined, hex: string | undefined): string => {
  if (escaped !== undefined) return escaped;
  return fromReference(decimal === undefined ? Number.parseInt(String(hex), 16) : Number.parseInt(decimal, 10));
};

/** The info string as remark reads it, with escapes and numeric character references decoded. */
export const decodeInfoString = (raw: string): string => raw.replace(REFERENCE, decodeOne);
