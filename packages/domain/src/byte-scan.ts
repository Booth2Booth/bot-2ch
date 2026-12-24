/** Bytes a scan asks for next. */
export type Need = { readonly at: number; readonly length: number };

/**
 * Reads a file of any size without holding it: the generator yields the position it needs and is resumed with the bytes
 * from there. The answer holds `length` bytes or more, and fewer only at the end of the file.
 */
export type Scan<T> = Generator<Need, T, Uint8Array>;

/** The scan, given up (undefined) once it has asked more than `limit` times. */
export const limited = function* <T>(scan: Scan<T>, limit: number): Scan<T | undefined> {
  let step = scan.next(new Uint8Array(0));
  for (let asked = 0; step.done !== true; asked = asked + 1) {
    if (asked === limit) return undefined;
    step = scan.next(yield step.value);
  }
  return step.value;
};
