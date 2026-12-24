import { okAsync } from 'neverthrow';
import { vi } from 'vitest';
import type { FileStore, ObjectRange, ObjectSnapshot } from '../../repositories/ports';

/** A body that arrives `chunkBytes` at a time, as R2's does. */
export const chunked = (bytes: Uint8Array, chunkBytes: number, onCancel: () => void = () => undefined): ReadableStream<Uint8Array> => {
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + chunkBytes));
      at = at + chunkBytes;
    },
    cancel: onCancel,
  });
};

/** One object in memory and the snapshot of it. */
export const storedObject = (bytes: Uint8Array, chunkBytes = 16) => {
  const partOf = ({ offset, length }: ObjectRange) => bytes.subarray(offset, offset + length);
  const cancelled = vi.fn<() => void>();
  const snapshot = {
    get: vi.fn<ObjectSnapshot['get']>((range) => okAsync(chunked(partOf(range), chunkBytes, cancelled))),
    getSpans: vi.fn<ObjectSnapshot['getSpans']>((spans) => {
      const parts = spans.map(({ rewrite = (chunk: Uint8Array) => chunk, ...range }) => rewrite(partOf(range), range.offset));
      return okAsync(new Response(Uint8Array.from(parts.flatMap((part) => [...part]))).body ?? new ReadableStream());
    }),
  };
  return { ...snapshot, cancelled, snapshot: vi.fn<FileStore['snapshot']>(() => snapshot) };
};
