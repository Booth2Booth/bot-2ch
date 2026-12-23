import type { PlatformFS } from './platform.ts';

const fsError = (code: string, call: string, path: string): Error => Object.assign(new Error(`${code}: ${call} ${path}`), { code });

const nextTask = async (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const notUsed = async (): Promise<never> => Promise.reject(new Error('not used by the claim'));

const NOT_USED = { createWith: notUsed, removeTree: notUsed, realPath: notUsed, makeTempDir: notUsed, truncate: notUsed };

type Inode = { bytes: Uint8Array; mtimeMs: number };

/**
 * An in-memory PlatformFS whose rename acts as Windows' MoveFileExW does: it opens the source when it starts and
 * moves that file, from wherever it is by then, a task later. Two renames of one source can both succeed (#55).
 * Paths are flat names; mkdir is a no-op. A file written or created is stamped with clock(); removed() lists every remove.
 */
export const windowsLikeFS = (clock: () => number): { readonly fs: PlatformFS; readonly names: () => readonly string[]; readonly removed: () => readonly string[] } => {
  let files: ReadonlyMap<string, Inode> = new Map();
  let removes: readonly string[] = [];
  const found = (call: string, path: string): Inode => {
    const inode = files.get(path);
    if (inode === undefined) throw fsError('ENOENT', call, path);
    return inode;
  };
  const put = (path: string, inode: Inode): void => {
    files = new Map([...files, [path, inode]]);
  };
  const encode = (data: string | Uint8Array): Uint8Array => (typeof data === 'string' ? new TextEncoder().encode(data) : data);
  const fs: PlatformFS = {
    ...NOT_USED,
    read: async (path) => found('read', path).bytes,
    write: async (path, data) => put(path, { bytes: encode(data), mtimeMs: clock() }),
    append: async (path, data) => {
      const before = files.get(path)?.bytes ?? new Uint8Array();
      put(path, { bytes: new Uint8Array([...before, ...encode(data)]), mtimeMs: clock() });
    },
    createExclusive: async (path) => {
      if (files.has(path)) throw fsError('EEXIST', 'createExclusive', path);
      put(path, { bytes: new Uint8Array(), mtimeMs: clock() });
    },
    rename: async (from, to) => {
      const inode = found('rename', from);
      await nextTask();
      files = new Map([...[...files].filter(([, other]) => other !== inode), [to, inode]]);
    },
    remove: async (path) => {
      removes = [...removes, path];
      found('remove', path);
      files = new Map([...files].filter(([name]) => name !== path));
    },
    list: async (dir) => [...files.keys()].filter((name) => name.startsWith(`${dir}/`)).map((name) => name.slice(dir.length + 1)),
    stat: async (path) => {
      const inode = found('stat', path);
      return { size: inode.bytes.length, mtimeMs: inode.mtimeMs };
    },
    mkdir: async () => undefined,
    chmod: async () => undefined,
    setMtime: async (path, at) => {
      found('setMtime', path).mtimeMs = at;
    },
  };
  return { fs, names: () => [...files.keys()].toSorted(), removed: () => removes };
};
