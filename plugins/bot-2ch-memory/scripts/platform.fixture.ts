import { nodeFS } from './platform-node.ts';
import type { PlatformFS } from './platform.ts';

type Call = keyof PlatformFS;

const later = async (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** nodeFS that logs each call as it settles; the slow ones settle 30 ms late, so a call nobody awaits is seen settling last. */
export const recordingFS = (slow: ReadonlySet<Call>): { readonly fs: PlatformFS; readonly settled: () => readonly Call[] } => {
  let settled: readonly Call[] = [];
  const wrap =
    <A extends unknown[], R>(name: Call, call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (slow.has(name)) await later(30);
      try {
        return await call(...args);
      } finally {
        settled = [...settled, name];
      }
    };
  const fs: PlatformFS = {
    read: wrap('read', nodeFS.read),
    write: wrap('write', nodeFS.write),
    append: wrap('append', nodeFS.append),
    rename: wrap('rename', nodeFS.rename),
    ...(nodeFS.createExclusive === undefined ? {} : { createExclusive: wrap('createExclusive', nodeFS.createExclusive) }),
    createWith: wrap('createWith', nodeFS.createWith),
    remove: wrap('remove', nodeFS.remove),
    removeTree: wrap('removeTree', nodeFS.removeTree),
    list: wrap('list', nodeFS.list),
    stat: wrap('stat', nodeFS.stat),
    realPath: wrap('realPath', nodeFS.realPath),
    mkdir: wrap('mkdir', nodeFS.mkdir),
    makeTempDir: wrap('makeTempDir', nodeFS.makeTempDir),
    chmod: wrap('chmod', nodeFS.chmod),
    truncate: wrap('truncate', nodeFS.truncate),
    setMtime: wrap('setMtime', nodeFS.setMtime),
  };
  return { fs, settled: () => settled };
};

/** nodeFS with one call failing as node:fs fails: an error carrying the errno code. */
export const failingFS = (name: Call, code: string): PlatformFS => ({ ...nodeFS, [name]: async () => Promise.reject(Object.assign(new Error(`${code}: ${name}`), { code })) });
