// Paths without node:path, which a mod cannot import. Both separators are read, since Windows hands out `\` paths; `/` is written.
const SEPARATOR = /[\\/]/;
const TRAILING = /[\\/]+$/;
const LEADING = /^[\\/]+/;
const ABSOLUTE = /^(?:[\\/]|[A-Za-z]:[\\/])/;
const ON_DRIVE = /^[A-Za-z]:[\\/]/;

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

// A path on a Windows drive is case-insensitive throughout (git and the model may spell it differently); a POSIX path is compared as written.
const sameSegment = (onDrive: boolean, outer: string, inner: string | undefined): boolean => (onDrive ? outer.toUpperCase() === inner?.toUpperCase() : outer === inner);

/** Whether two absolute paths name the same place, as written. */
export const samePath = (a: string, b: string): boolean => {
  if (!isAbsolutePath(a) || !isAbsolutePath(b)) return false;
  const one = segmentsOf(a);
  const other = segmentsOf(b);
  return one.length === other.length && one.every((segment, i) => sameSegment(ON_DRIVE.test(a), segment, other[i]));
};

/** The path below base, written with `/`, when it lies strictly inside it; null otherwise. Both must be absolute. */
export const within = (base: string, path: string): string | null => {
  if (!isAbsolutePath(base) || !isAbsolutePath(path)) return null;
  const outer = segmentsOf(base);
  const inner = segmentsOf(path);
  const onDrive = ON_DRIVE.test(base);
  const inside = inner.length > outer.length && outer.every((segment, i) => sameSegment(onDrive, segment, inner[i]));
  return inside ? inner.slice(outer.length).join('/') : null;
};
