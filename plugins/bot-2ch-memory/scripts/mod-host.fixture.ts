// No node:* here: the `claude plugin test` kit imports this file too.

type File = { readonly text: string; readonly mtimeMs: number; readonly version: number };

/** A host fs error as `$.fs` words it: the errno only in the message. */
export const hooksError = (call: string, path: string, code: string): Error => new Error(`HooksError: bot-2ch-memory: $.fs.${call}(${path}) failed: ${code}`);

const toBase64 = (text: string): string => btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''));

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

// Windows' `claude plugin test` hands the $.fs hooks native paths (C:\work\repo) for the POSIX ones the mod named.
const keyOf = (path: string): string => path.replace(/^[A-Za-z]:(?=[\\/])/, '').replaceAll('\\', '/');

/** Files in memory, keyed by their absolute path; a directory is one of dirs or any prefix of a file, as $.fs.write makes the parents. */
export const createMemoryFiles = (seed: Readonly<Record<string, string>> = {}, dirs: readonly string[] = []) => {
  const files = new Map<string, File>(Object.entries(seed).map(([path, text]) => [keyOf(path), { text, mtimeMs: Date.now(), version: 1 }]));
  const fileAt = (call: string, path: string): File => {
    const file = files.get(keyOf(path));
    if (file === undefined) throw hooksError(call, path, 'ENOENT');
    return file;
  };
  const isDir = (path: string): boolean => dirs.includes(keyOf(path)) || [...files.keys()].some((name) => name.startsWith(`${keyOf(path)}/`));
  return {
    read: (path: string): { readonly base64: string } => ({ base64: toBase64(fileAt('read', path).text) }),
    // mtime is the wall clock, as on disk: the spool tells an idle session's file by its age.
    // With ifVersion it writes only while the file stands at that version (0: absent), as $.fs.write does.
    write: (path: string, text: string, ifVersion?: number): { readonly isSet: boolean; readonly version: number } => {
      const version = files.get(keyOf(path))?.version ?? 0;
      if (ifVersion !== undefined && ifVersion !== version) return { isSet: false, version };
      files.set(keyOf(path), { text, mtimeMs: Date.now(), version: version + 1 });
      return { isSet: true, version: version + 1 };
    },
    rename: (from: string, to: string): void => {
      files.set(keyOf(to), fileAt('rename', from));
      files.delete(keyOf(from));
    },
    remove: (path: string): void => {
      fileAt('remove', path);
      files.delete(keyOf(path));
    },
    list: (native: string): readonly { readonly name: string; readonly kind: 'file' | 'dir' }[] => {
      const dir = keyOf(native);
      if (!isDir(dir)) throw hooksError('list', dir, 'ENOENT');
      const names = new Set([...files.keys()].filter((name) => name.startsWith(`${dir}/`)).map((name) => name.slice(dir.length + 1).split('/')[0] ?? ''));
      return [...names].map((name) => ({ name, kind: files.has(`${dir}/${name}`) ? 'file' : 'dir' }));
    },
    stat: (native: string): { readonly size: number; readonly mtimeMs: number; readonly realPath: string } => {
      const path = keyOf(native);
      const file = files.get(path);
      if (file !== undefined) return { size: new TextEncoder().encode(file.text).length, mtimeMs: file.mtimeMs, realPath: path };
      if (isDir(path)) return { size: 0, mtimeMs: 1, realPath: path };
      throw hooksError('stat', native, 'ENOENT');
    },
    text: (path: string): string | undefined => files.get(keyOf(path))?.text,
    paths: (): readonly string[] => [...files.keys()].sort(),
    has: (path: string): boolean => files.has(keyOf(path)),
    isDir,
    dirOf: parentOf,
  };
};

export type MemoryFiles = ReturnType<typeof createMemoryFiles>;

export type BoardCall = { readonly name: string; readonly args: Readonly<Record<string, unknown>> };

export const FAKE_TRIP = 'R0yyqJzG5O';

/** A stateful stand-in for the bot-2ch MCP endpoint behind `$.http.fetch`: read_thread returns what post stored. */
export const createFakeBoard = () => {
  const calls: BoardCall[] = [];
  const posts: { readonly no: number; readonly author_display: string; readonly trip: string; readonly body: string }[] = [];
  const threads: { readonly id: string; readonly title: string; readonly state: string }[] = [];
  const store = (args: Readonly<Record<string, unknown>>): number => {
    posts.splice(posts.length, 0, { no: posts.length + 1, author_display: String(args['author']).split('#')[0] ?? '', trip: FAKE_TRIP, body: String(args['body']) });
    return posts.length;
  };
  const answer = (call: BoardCall): unknown => {
    switch (call.name) {
      case 'list_threads':
        return { threads };
      case 'create_board':
        return { slug: call.args['board'] };
      case 'create_thread':
        threads.splice(threads.length, 0, { id: 'th_1', title: String(call.args['title']), state: 'open' });
        return { thread_id: 'th_1', no: store(call.args), trip: FAKE_TRIP };
      case 'post':
        return { no: store(call.args), trip: FAKE_TRIP };
      case 'read_thread':
        return { posts };
      case 'get_mentions':
        return { mentions: [], next_since: 'cursor-1' };
      default:
        return null;
    }
  };
  const respond = (body: string): { readonly status: number; readonly ok: boolean; readonly headers: Record<string, string>; readonly text: string } => {
    const params = Object(Reflect.get(Object(JSON.parse(body)), 'params'));
    const call: BoardCall = { name: String(Reflect.get(params, 'name')), args: Object(Reflect.get(params, 'arguments')) };
    calls.splice(calls.length, 0, call);
    const text = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(answer(call)) }] } });
    return { status: 200, ok: true, headers: { 'content-type': 'application/json' }, text };
  };
  return { calls, posts, respond };
};

export type FakeBoard = ReturnType<typeof createFakeBoard>;
