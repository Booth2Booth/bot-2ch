import type { Scan } from '@bot-2ch/domain/byte-scan';
import { concat } from '@bot-2ch/domain/concat';
import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, ok, ResultAsync } from 'neverthrow';
import type { Result } from 'neverthrow';
import type { ObjectSnapshot } from '../../repositories/ports';

/** Times one scan may open the object: a movie in fragments takes one for each. */
export const MAX_SCAN_READS = 256;

/** Bytes one scan may read: an image, or a live recording, is read to its end. */
export const MAX_SCAN_BYTES = 256 * 1024 * 1024;

/** A shorter stretch that nobody asked for is read and dropped, which is faster than another request. */
export const JUMP_BYTES = 1024 * 1024;

type Source = Pick<ObjectSnapshot, 'get'>;

/** The bytes, or undefined past the bounds above. */
type Read = Result<Uint8Array | undefined, StorageUnavailableError>;

type Reader = ReadableStreamDefaultReader<Uint8Array>;

/** Bytes of the object and where they start. */
type Held = { readonly held: Uint8Array; readonly heldAt: number };

const NONE = new Uint8Array(0);

const nextChunk = (reader: Reader): ResultAsync<Uint8Array | undefined, StorageUnavailableError> =>
  ResultAsync.fromPromise(reader.read(), (cause) => new StorageUnavailableError({ cause })).map((chunk) => chunk.value);

const cancel = async (reader: Reader): Promise<void> => {
  try {
    await reader.cancel();
  } catch {
    // The body already failed, which the read reported.
  }
};

/** Reads on from the end of what is held until it reaches `end`, and keeps [at, end); undefined past `budget` bytes. */
const readTo = async (
  reader: Reader,
  { held, heldAt }: Held,
  at: number,
  end: number,
  budget: number,
): Promise<Result<{ readonly held: Uint8Array; readonly received: number } | undefined, StorageUnavailableError>> => {
  const from = heldAt + held.length;
  const chunks = new Set([held.subarray(Math.min(at - heldAt, held.length))]);
  let position = from;
  while (position < end) {
    const read = await nextChunk(reader);
    if (read.isErr()) return err(read.error);
    const chunk = read.value;
    if (chunk === undefined) return err(new StorageUnavailableError({ cause: new Error('file object is shorter than its row') }));
    if (position + chunk.length - from > budget) return ok(undefined);
    chunks.add(chunk.subarray(Math.min(Math.max(at - position, 0), chunk.length)));
    position = position + chunk.length;
  }
  return ok({ held: concat([...chunks]), received: position - from });
};

/** One window of the object that moves with the scan: only what the scan last asked for is held. */
const createWindow = (source: Source, size: number) => {
  let reader: Reader | undefined;
  let held: Uint8Array = NONE;
  let heldAt = 0;
  let opened = 0;
  let received = 0;

  const close = async (): Promise<void> => {
    if (reader !== undefined) await cancel(reader);
  };

  const open = async (at: number): Promise<Result<Reader, StorageUnavailableError>> => {
    await close();
    opened = opened + 1;
    held = NONE;
    heldAt = at;
    return source.get({ offset: at, length: size - at }).map((body) => {
      const opening = body.getReader();
      reader = opening;
      return opening;
    });
  };

  const fill = async (from: Reader, at: number, end: number): Promise<Read> => {
    const read = await readTo(from, { held, heldAt }, at, end, MAX_SCAN_BYTES - received);
    if (read.isErr()) return err(read.error);
    if (read.value === undefined) return ok(undefined);
    received = received + read.value.received;
    held = read.value.held;
    heldAt = at;
    return ok(held);
  };

  /** The bytes when they are here already, so that a scan of many small steps does not wait at each. */
  const look = (at: number, length: number): Uint8Array | undefined => {
    const end = Math.min(at + length, size);
    if (end <= at) return NONE;
    return at >= heldAt && end <= heldAt + held.length ? held.subarray(at - heldAt) : undefined;
  };

  const read = async (at: number, length: number): Promise<Read> => {
    const end = Math.min(at + length, size);
    if (reader !== undefined && at >= heldAt && at - (heldAt + held.length) <= JUMP_BYTES) return fill(reader, at, end);
    if (opened === MAX_SCAN_READS) return ok(undefined);
    const reopened = await open(at);
    return reopened.isErr() ? err(reopened.error) : fill(reopened.value, at, end);
  };

  return { look, read, close };
};

const run = async <T>(source: Source, size: number, scan: Scan<T>): Promise<Result<T | undefined, StorageUnavailableError>> => {
  const window = createWindow(source, size);
  try {
    let step = scan.next(NONE);
    while (step.done !== true) {
      const { at, length } = step.value;
      const here = window.look(at, length);
      if (here !== undefined) {
        step = scan.next(here);
        continue;
      }
      const read = await window.read(at, length);
      if (read.isErr()) return err(read.error);
      if (read.value === undefined) return ok(undefined);
      step = scan.next(read.value);
    }
    return ok(step.value);
  } finally {
    await window.close();
  }
};

/** Runs a scan over the object without holding it; undefined when the scan goes past the bounds above. */
export const scanObject = <T>(source: Source, size: number, scan: Scan<T>): ResultAsync<T | undefined, StorageUnavailableError> => new ResultAsync(run(source, size, scan));
