import type { HttpFetch } from './platform.ts';

/**
 * A fetch whose every answer has a body that counts as settled once it is read to the end or cancelled.
 * An answer dropped half-read keeps its socket busy, the one handle that could outlive a hook's run.
 */
export const settlingFetch = (status: number, body = 'x'.repeat(64 * 1024)): { readonly fetchFn: HttpFetch; readonly unsettled: () => number; readonly answers: () => number } => {
  let open: ReadonlySet<number> = new Set();
  let count = 0;
  const settle = (id: number): void => {
    open = new Set([...open].filter((other) => other !== id));
  };
  const fetchFn: HttpFetch = async () => {
    const id = count;
    count = count + 1;
    open = new Set([...open, id]);
    // The stream fills its queue with the body on its own; only a reader asks for the second pull, which ends it.
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        pulls = pulls + 1;
        if (pulls === 1) return controller.enqueue(new TextEncoder().encode(body));
        controller.close();
        settle(id);
      },
      cancel: () => settle(id),
    });
    return new Response(stream, { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetchFn, unsettled: () => open.size, answers: () => count };
};
