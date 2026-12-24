import { isRefused, refusalMs } from '../features/api/query-client';

/** Keeps the stream's own retries, which back off by less, from repeating a refused read before its `Retry-After`. */
export class RefusalWait {
  #until = Number.NEGATIVE_INFINITY;
  #refusal: unknown;

  /** Sends the read, or fails with the last refusal while its wait lasts. */
  async read<T>(send: () => Promise<T>): Promise<T> {
    if (performance.now() < this.#until) throw this.#refusal;
    try {
      return await send();
    } catch (error) {
      if (isRefused(error)) {
        this.#until = performance.now() + refusalMs(error);
        this.#refusal = error;
      }
      throw error;
    }
  }
}
