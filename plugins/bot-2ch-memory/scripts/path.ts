// Paths without node:path, which a mod cannot import. Both separators are read, since Windows hands out `\` paths; `/` is written.
const SEPARATOR = /[\\/]/;
const TRAILING = /[\\/]+$/;
const LEADING = /^[\\/]+/;
const ABSOLUTE = /^(?:[\\/]|[A-Za-z]:[\\/])/;
const DRIVE = /^[A-Za-z]:$/;

export const joinPath = (first: string, ...rest: readonly string[]): string => rest.reduce((joined, part) => `${joined.replace(TRAILING, '')}/${part.replace(LEADING, '')}`, first);

export const baseName = (path: string): string => path.replace(TRAILING, '').replace(/.*[\\/]/, '');

/** The parent directory; '.' for a bare name, the root for a file at the root. */
export const dirName = (path: string): string => {
  const trimmed = path.replace(TRAILING, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (cut < 0) return '.';
  return cut === 0 ? path.slice(0, 1) : trimmed.slice(0, cut);
};

/** The same path written with `/`, as records show it on every platform. */
export const toSlashes = (path: string): string => path.replaceAll('\\', '/');

export const isAbsolutePath = (path: string): boolean => ABSOLUTE.test(path);

const step = (segments: readonly string[], segment: string): readonly string[] => {
  if (segment === '' || segment === '.') return segments;
  return segment === '..' ? segments.slice(0, -1) : [...segments, segment];
};

/** An absolute path as its segments, with `.` and `..` folded. */
const segmentsOf = (path: string): readonly string[] => path.split(SEPARATOR).reduce(step, []);

// Windows drive letters are case-insensitive (C: and c: are one drive); every other segment is compared as written.
const sameSegment = (outer: string, inner: string | undefined, i: number): boolean => (i === 0 && DRIVE.test(outer) ? outer.toUpperCase() === inner?.toUpperCase() : outer === inner);

/** The path below base, written with `/`, when it lies strictly inside it; null otherwise. Both must be absolute. */
export const within = (base: string, path: string): string | null => {
  if (!isAbsolutePath(base) || !isAbsolutePath(path)) return null;
  const outer = segmentsOf(base);
  const inner = segmentsOf(path);
  const inside = inner.length > outer.length && outer.every((segment, i) => sameSegment(segment, inner[i], i));
  return inside ? inner.slice(outer.length).join('/') : null;
};
