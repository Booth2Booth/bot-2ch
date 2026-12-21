import type { RunError } from './platform.ts';
import { err, fromPromise, type Result } from './result.ts';
import { summaryOf, summaryPrompt, type Summarizer } from './summarize.ts';
import { fieldOf } from './values.ts';

/** The part of a mod's `$` the summarizer calls: `$.model.complete`, which answers rather than throws. */
export type ModModelHost = {
  readonly model: {
    readonly complete: (request: {
      readonly model: string;
      readonly prompt: string;
      readonly timeoutMs: number;
    }) => Promise<
      | { readonly isAnswered: true; readonly text: string }
      | { readonly isAnswered: false; readonly reason: 'api-error'; readonly status: number | null; readonly error: string }
      | { readonly isAnswered: false; readonly reason: 'empty-reply' | 'aborted' }
    >;
  };
};

type ModelAnswer = Awaited<ReturnType<ModModelHost['model']['complete']>>;

/** Under the 30 s `$.session.waitUntil` gives a headless run's flush, with room left to post. */
export const MOD_SUMMARIZE_TIMEOUT_MS = 20_000;

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Only the reason, the status and the error's kind: never the reply's text.
const resultOf = (answer: ModelAnswer): Result<string, RunError> => {
  if (answer.isAnswered) return summaryOf(answer.text);
  switch (answer.reason) {
    case 'aborted':
      return err({ kind: 'timeout' });
    case 'empty-reply':
      return summaryOf('');
    case 'api-error':
      return err({ kind: 'failed', message: `api-error ${answer.status ?? 'none'} ${answer.error}` });
    // The answer comes from the host, which may name a reason this build does not.
    default: {
      const unknown: never = answer;
      return err({ kind: 'failed', message: `model: ${String(fieldOf(unknown, 'reason'))}` });
    }
  }
};

/** Claude Code's summarizer: haiku through the session's own client, so no `claude -p` process starts; msLeft is what the flush can give it. */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
export function modSummarizer(host: ModModelHost, msLeft: () => number): Summarizer {
  return async (material) => {
    const timeoutMs = Math.min(MOD_SUMMARIZE_TIMEOUT_MS, msLeft());
    if (timeoutMs <= 0) return err({ kind: 'timeout' });
    const answer = await fromPromise(host.model.complete({ model: 'haiku', prompt: summaryPrompt(material), timeoutMs }), messageOf);
    return answer.ok ? resultOf(answer.value) : err({ kind: 'failed', message: answer.error });
  };
}
