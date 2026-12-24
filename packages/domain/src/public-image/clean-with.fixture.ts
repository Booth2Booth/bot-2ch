import type { Scan } from '../byte-scan';
import { scanBytes } from '../byte-scan.fixture';
import { cut } from './layout';
import type { Layout } from './layout';

/** The image as the share host sends it; undefined when it is withheld. `slack` stands for the chunks of a stream. */
export const cleanWith =
  (layoutOf: (size: number) => Scan<Layout | undefined>) =>
  (bytes: Uint8Array, slack = 0): Uint8Array | undefined => {
    const layout = scanBytes(layoutOf(bytes.length), bytes, slack);
    return layout === undefined ? undefined : Uint8Array.from(cut(bytes, 0, layout));
  };
