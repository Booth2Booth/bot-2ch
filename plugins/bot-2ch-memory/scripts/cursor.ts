import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import type { PlatformFS } from './platform.ts';
import { fromPromise, type Result } from './result.ts';

export type CursorError = { readonly kind: 'io'; readonly message: string };

type Cursors = Readonly<Record<string, string>>;

const DIR_MODE = 0o700;

const cursorFile = (dataDir: string): string => join(dataDir, 'mentions.json');

const toIOError = (e: unknown): CursorError => ({ kind: 'io', message: String(e) });

const toCursors = (text: string): Cursors => {
  try {
    const parsed: unknown = JSON.parse(text);
    return Object.fromEntries(Object.entries(Object(parsed)).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
};

const readCursors = async (fs: PlatformFS, dataDir: string): Promise<Cursors> => {
  const read = await fromPromise(fs.read(cursorFile(dataDir)), toIOError);
  return read.ok ? toCursors(new TextDecoder().decode(read.value)) : {};
};

/** get_mentions' next_since for this trip, so each mention is recalled once. */
export const readSince = async (fs: PlatformFS, dataDir: string, trip: string): Promise<string | null> => {
  const cursors = await readCursors(fs, dataDir);
  return Object.hasOwn(cursors, trip) ? (cursors[trip] ?? null) : null;
};

const write = async (fs: PlatformFS, dataDir: string, cursors: Cursors): Promise<void> => {
  const temp = join(dataDir, `.mentions-${randomUUID()}.tmp`);
  await fs.mkdir(dataDir, { mode: DIR_MODE });
  await fs.write(temp, JSON.stringify(cursors));
  await fs.rename(temp, cursorFile(dataDir));
};

export const saveSince = async (fs: PlatformFS, dataDir: string, trip: string, since: string): Promise<Result<void, CursorError>> =>
  fromPromise(write(fs, dataDir, { ...(await readCursors(fs, dataDir)), [trip]: since }), toIOError);
