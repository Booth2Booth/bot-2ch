import { overwritten } from '../byte-patch';
import type { Patch } from '../byte-patch';
import { scanBytes } from '../byte-scan.fixture';
import type { Scan } from '../byte-scan';

/** The file as the share host sends it; undefined when it is withheld. */
export const patchedWith =
  (patchesOf: (size: number) => Scan<readonly Patch[] | undefined>) =>
  (bytes: Uint8Array, slack = 0): Uint8Array | undefined => {
    const patches = scanBytes(patchesOf(bytes.length), bytes, slack);
    return patches === undefined ? undefined : overwritten(bytes, 0, patches);
  };
