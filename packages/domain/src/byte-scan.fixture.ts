import type { Scan } from './byte-scan';

/** Runs a scan over bytes in memory. `slack`: how many bytes past the asked ones each answer holds, as a stream's chunks do. */
export const scanBytes = <T>(scan: Scan<T>, bytes: Uint8Array, slack = 0): T | undefined => {
  let step = scan.next(new Uint8Array(0));
  while (step.done !== true) {
    const { at, length } = step.value;
    step = scan.next(bytes.subarray(at, at + length + slack));
  }
  return step.value;
};
