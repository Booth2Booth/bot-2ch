import { open } from 'node:fs/promises';

import { toToolEvents, type Place, type SpoolEvent } from './events.ts';
import { fromPromise, fromThrowable } from './result.ts';
import { fieldOf } from './values.ts';

export type TranscriptRead = { readonly events: readonly SpoolEvent[]; readonly nextOffset: number };

/** One Stop reads at most this much of the transcript; the rest waits for the next Stop. */
export const MAX_READ_BYTES = 2 * 1024 * 1024;

const NEWLINE = 0x0a;
const NOTHING: TranscriptRead = { events: [], nextOffset: 0 };

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const toolEventsOf = (block: unknown, place: Place): readonly SpoolEvent[] => {
  const name = str(fieldOf(block, 'name'));
  if (fieldOf(block, 'type') !== 'tool_use' || name === undefined) return [];
  return toToolEvents({ hook_event_name: 'PostToolUse', session_id: '', cwd: '', tool_name: name, tool_input: fieldOf(block, 'input') }, place);
};

// Only assistant records: api-request-blob and the like repeat the same tool calls.
const lineEvents = (line: string, place: Place): readonly SpoolEvent[] => {
  const record = fromThrowable(() => JSON.parse(line) as unknown, String);
  if (!record.ok || fieldOf(record.value, 'type') !== 'assistant') return [];
  const content = fieldOf(fieldOf(record.value, 'message'), 'content');
  return Array.isArray(content) ? content.flatMap((block) => toolEventsOf(block, place)) : [];
};

/** The bytes up to the last newline; a chunk of one unfinished line longer than the cap is skipped whole. */
const completeLength = (chunk: Buffer, reachedCap: boolean): number => {
  const end = chunk.lastIndexOf(NEWLINE) + 1;
  return end === 0 && reachedCap ? chunk.length : end;
};

type Handle = Awaited<ReturnType<typeof open>>;

// null when offset is past the end: the transcript at this path is a new one.
const readFrom = async (handle: Handle, offset: number): Promise<Buffer | null> => {
  const { size } = await handle.stat();
  if (offset > size) return null;
  const length = Math.min(size - offset, MAX_READ_BYTES);
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, offset);
  return buffer.subarray(0, bytesRead);
};

const readChunk = async (path: string, offset: number): Promise<Buffer | null> => {
  const handle = await fromPromise(open(path, 'r'), String);
  if (!handle.ok) return null;
  const read = await fromPromise(readFrom(handle.value, offset), String);
  await fromPromise(handle.value.close(), String);
  return read.ok ? read.value : null;
};

/** Tool calls the transcript gained since offset, and where the next read starts. A missing or shorter file starts over at 0. */
export const readToolEventsSince = async (path: string, offset: number, place: Place): Promise<TranscriptRead> => {
  const chunk = await readChunk(path, offset);
  if (chunk === null) return NOTHING;
  const length = completeLength(chunk, chunk.length === MAX_READ_BYTES);
  const events = chunk
    .subarray(0, length)
    .toString('utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => lineEvents(line, place));
  return { events, nextOffset: offset + length };
};
