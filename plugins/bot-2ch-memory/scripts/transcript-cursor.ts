import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import type { Place, SpoolEvent } from './events.ts';
import type { PlatformFS } from './platform.ts';
import { fromPromise, fromThrowable } from './result.ts';
import { readToolEventsSince, type TranscriptRead } from './transcript.ts';
import { fieldOf, sha16 } from './values.ts';

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

// One file per session: a Stop and the next prompt of another session never write the same file.
const cursorDir = (dataDir: string): string => join(dataDir, 'transcripts');

const cursorFile = (dataDir: string, sessionID: string): string => join(cursorDir(dataDir), `${sha16(sessionID)}.json`);

const readOffset = async (fs: PlatformFS, dataDir: string, sessionID: string): Promise<number | null> => {
  const read = await fromPromise(fs.read(cursorFile(dataDir, sessionID)), String);
  const parsed = read.ok ? fromThrowable(() => JSON.parse(new TextDecoder().decode(read.value)) as unknown, String) : null;
  const offset = parsed?.ok === true ? fieldOf(parsed.value, 'offset') : undefined;
  return typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 ? offset : null;
};

const persist = async (fs: PlatformFS, dataDir: string, sessionID: string, offset: number): Promise<void> => {
  const temp = join(cursorDir(dataDir), `.${randomUUID()}.tmp`);
  await fs.mkdir(cursorDir(dataDir), { mode: DIR_MODE });
  await fs.write(temp, JSON.stringify({ offset }), { mode: FILE_MODE });
  await fs.rename(temp, cursorFile(dataDir, sessionID));
};

const saveOffset = async (fs: PlatformFS, dataDir: string, sessionID: string, offset: number): Promise<void> => {
  await fromPromise(persist(fs, dataDir, sessionID, offset), String);
};

const sizeOf = async (fs: PlatformFS, path: string): Promise<number> => {
  const stats = await fromPromise(fs.stat(path), String);
  return stats.ok ? stats.value.size : 0;
};

/** At a prompt: the turn's tool calls start at the transcript's end. A cursor a Stop has not read yet is kept. */
export const markTurnStart = async (fs: PlatformFS, dataDir: string, sessionID: string, transcriptPath: string): Promise<void> => {
  if ((await readOffset(fs, dataDir, sessionID)) !== null) return;
  await saveOffset(fs, dataDir, sessionID, await sizeOf(fs, transcriptPath));
};

/** Bounds one Stop's reading, and so its time; a turn past it goes on at the next Stop. Real turns reach 22 MiB. */
export const MAX_TURN_BYTES = 64 * 1024 * 1024;

const readUpTo = async (path: string, offset: number, place: Place, budget: number): Promise<TranscriptRead> => {
  const read = await readToolEventsSince(path, offset, place);
  const used = read.nextOffset - offset;
  if (used <= 0 || used >= budget) return read;
  const rest = await readUpTo(path, read.nextOffset, place, budget - used);
  return rest.nextOffset === 0 ? read : { events: [...read.events, ...rest.events], nextOffset: rest.nextOffset };
};

/** At Stop: the tool calls written since the cursor, which then moves past them. Without a cursor, none. */
export const takeTurnTools = async (fs: PlatformFS, dataDir: string, sessionID: string, transcriptPath: string, place: Place, maxBytes = MAX_TURN_BYTES): Promise<readonly SpoolEvent[]> => {
  const offset = await readOffset(fs, dataDir, sessionID);
  if (offset === null) {
    await saveOffset(fs, dataDir, sessionID, await sizeOf(fs, transcriptPath));
    return [];
  }
  const read = await readUpTo(transcriptPath, offset, place, maxBytes);
  await saveOffset(fs, dataDir, sessionID, read.nextOffset);
  return read.events;
};
