import type { Scan } from '@bot-2ch/domain/byte-scan';
import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import type { ObjectRange } from '../../repositories/ports';
import { JUMP_BYTES, MAX_SCAN_BYTES, MAX_SCAN_READS, scanObject } from './scan-object';
import { storedObject } from './stored-object.fixture';

const DIGITS = Uint8Array.from({ length: 100 }, (_, index) => index);

/** Reads `length` bytes at each position and returns the first and last byte of every answer. */
const lookAt = function* (...needs: readonly (readonly [at: number, length: number])[]): Scan<readonly (readonly [number | undefined, number | undefined])[]> {
  let seen: readonly (readonly [number | undefined, number | undefined])[] = [];
  for (const [at, length] of needs) {
    const bytes = (yield { at, length }).subarray(0, length);
    seen = [...seen, [bytes[0], bytes.at(-1)]];
  }
  return seen;
};

describe('scanObject', () => {
  it.each([1, 3, 7, 16, 100])('answers with the bytes at each position, whatever the chunks (%i bytes)', async (chunkBytes) => {
    const files = storedObject(DIGITS, chunkBytes);
    const scan = lookAt([0, 4], [2, 10], [12, 1], [40, 30], [40, 2], [95, 5], [95, 50], [100, 1]);

    expect(await scanObject(files, 100, scan)).toEqual(
      ok([
        [0, 3],
        [2, 11],
        [12, 12],
        [40, 69],
        [40, 41],
        [95, 99],
        [95, 99],
        [undefined, undefined],
      ]),
    );
    expect(files.get.mock.calls).toEqual([[{ offset: 0, length: 100 }]]);
  });

  it('opens the object again to go back, or to jump over a long stretch', async () => {
    const size = JUMP_BYTES + 1000;
    const files = storedObject(new Uint8Array(size), 64);

    await scanObject(files, size, lookAt([0, 64], [64 + JUMP_BYTES, 1], [10, 1]));

    expect(files.get.mock.calls.map(([range]) => range.offset)).toEqual([0, 10]);
    expect(files.cancelled).toHaveBeenCalledTimes(2);

    await scanObject(files, size, lookAt([0, 64], [65 + JUMP_BYTES, 1]));
    expect(files.get.mock.calls.map(([range]) => range)).toEqual([0, 10, 0, 65 + JUMP_BYTES].map((offset) => ({ offset, length: size - offset })));
  });

  it('goes back inside what it holds, and on from its start, without another read', async () => {
    const files = storedObject(DIGITS, 64);

    expect(await scanObject(files, 100, lookAt([0, 64], [10, 4], [0, 4], [10, 54], [0, 4], [0, 90], [0, 1]))).toEqual(
      ok([
        [0, 63],
        [10, 13],
        [0, 3],
        [10, 63],
        [0, 3],
        [0, 89],
        [0, 0],
      ]),
    );
    expect(files.get).toHaveBeenCalledTimes(1);
  });

  it('hands on a chunk that holds the answer without a copy', async () => {
    const chunk = new Uint8Array(64);
    const get = () => okAsync(new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(chunk) }));
    const bufferOf = function* (): Scan<ArrayBufferLike> {
      return (yield { at: 0, length: 2 }).buffer;
    };

    expect((await scanObject({ get }, 64, bufferOf()))._unsafeUnwrap()).toBe(chunk.buffer);
  });

  it('asks the store for nothing at the end of the object', async () => {
    const files = storedObject(DIGITS);

    expect(await scanObject(files, 100, lookAt([100, 1]))).toEqual(ok([[undefined, undefined]]));
    expect(files.get).not.toHaveBeenCalled();
  });

  it('has one read open at a time, and none once it answers', async () => {
    let log: readonly string[] = [];
    const note = (entry: string) => {
      log = [...log, entry];
    };
    const get = ({ offset }: ObjectRange) => {
      note(`open ${offset}`);
      return okAsync(
        new ReadableStream<Uint8Array>({
          start: (controller) => controller.enqueue(DIGITS.slice(offset)),
          cancel: async () => {
            await new Promise((resolve) => setTimeout(resolve, 1));
            note(`closed ${offset}`);
          },
        }),
      );
    };
    await scanObject({ get }, 100, lookAt([50, 1], [10, 1]));

    expect(log).toEqual(['open 50', 'closed 50', 'open 10', 'closed 10']);
  });

  it('closes what it reads once the scan is done, and reads nothing for a scan that asks for nothing', async () => {
    const files = storedObject(DIGITS);
    await scanObject(files, 100, lookAt([0, 1]));
    expect(files.cancelled).toHaveBeenCalledTimes(1);

    const untouched = storedObject(DIGITS);
    expect(await scanObject(untouched, 100, lookAt())).toEqual(ok([]));
    expect(untouched.get).not.toHaveBeenCalled();
  });

  it('takes a long stretch in tiny chunks in one pass', async () => {
    const files = storedObject(new Uint8Array(100_000).fill(7), 1);
    const started = performance.now();

    expect(await scanObject(files, 100_000, lookAt([0, 100_000]))).toEqual(ok([[7, 7]]));
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('gives up on a scan that opens the object too often', async () => {
    const back = (count: number) => Array.from({ length: count }, (_, index) => [(count - index) % 90, 1] as const);
    const files = storedObject(DIGITS, 1);
    const steps = Array.from({ length: MAX_SCAN_READS }, (_, index) => [index % 2 === 0 ? 50 : 10, 1] as const);

    expect((await scanObject(files, 100, lookAt(...steps))).unwrapOr(undefined)).toHaveLength(MAX_SCAN_READS);
    expect(files.get.mock.calls.length).toBeLessThanOrEqual(MAX_SCAN_READS);
    expect(await scanObject(files, 100, lookAt(...steps, ...steps, ...back(3)))).toEqual(ok(undefined));
  });

  it('gives up on a scan that reads too much', async () => {
    const megabyte = new Uint8Array(1024 * 1024);
    const endless = { get: () => okAsync(new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(megabyte) })) };
    const everyMegabyte = function* (count: number): Scan<number> {
      for (let index = 0; index < count; index = index + 1) yield { at: index * megabyte.length, length: megabyte.length };
      return count;
    };
    const count = MAX_SCAN_BYTES / megabyte.length;

    expect(await scanObject(endless, MAX_SCAN_BYTES * 2, everyMegabyte(count))).toEqual(ok(count));
    expect(await scanObject(endless, MAX_SCAN_BYTES * 2, everyMegabyte(count + 1))).toEqual(ok(undefined));
  });

  it('reports a storage failure, a body that breaks and an object shorter than its row', async () => {
    const failure = new StorageUnavailableError();
    const cause = new Error('reset');
    const broken = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(cause) });

    expect(await scanObject({ get: () => errAsync(failure) }, 9, lookAt([0, 1]))).toEqual(err(failure));
    expect(await scanObject({ get: () => okAsync(broken) }, 9, lookAt([0, 1]))).toEqual(err(new StorageUnavailableError({ cause })));
    expect((await scanObject(storedObject(DIGITS), 101, lookAt([95, 6])))._unsafeUnwrapErr().cause).toEqual(new Error('file object is shorter than its row'));
  });
});
