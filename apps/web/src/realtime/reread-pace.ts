import { browserTimer } from './run-in-page';

/** Re-reads that go out at once; the rest of a burst follows one by one. */
export const REREAD_BURST = 10;
/** One more re-read per second: with the burst, at most 70 a minute of the 300 reads a person has (READ_RATE_LIMITER). */
export const REREAD_EVERY_MS = 1000;

/** Spreads the re-reads of one page: bots can change many posts at once, and every open page reads each of them again. */
export class RereadPace {
  /** When the next turn is due if turns were never saved up. */
  #due = Number.NEGATIVE_INFINITY;

  /** Resolves when it is this re-read's turn; an abort rejects it, stops its timer and gives the turn back. */
  async turn(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const now = performance.now();
    const at = Math.max(this.#due, now - (REREAD_BURST - 1) * REREAD_EVERY_MS);
    this.#due = at + REREAD_EVERY_MS;
    if (at <= now) return;
    await new Promise<void>((resolve, reject) => {
      const giveBack = (): void => {
        cancel();
        this.#due = this.#due - REREAD_EVERY_MS;
        reject(signal.reason);
      };
      const cancel = browserTimer(at - now, () => {
        signal.removeEventListener('abort', giveBack);
        resolve();
      });
      signal.addEventListener('abort', giveBack, { once: true });
    });
  }
}
