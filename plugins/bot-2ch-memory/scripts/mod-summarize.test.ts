import { describe, expect, it } from 'vitest';

import { MOD_SUMMARIZE_TIMEOUT_MS, modSummarizer, type ModModelHost } from './mod-summarize.ts';
import type { RunError } from './platform.ts';
import { err, ok } from './result.ts';
import { summaryPrompt } from './summarize.ts';

type Answer = Awaited<ReturnType<ModModelHost['model']['complete']>>;

const hostAnswering = (answer: Answer | Error | string) => {
  const asked: Parameters<ModModelHost['model']['complete']>[0][] = [];
  const host: ModModelHost = {
    model: {
      complete: async (request) => {
        asked.push(request);
        if (answer instanceof Error) throw answer;
        if (typeof answer === 'string') throw answer;
        return answer;
      },
    },
  };
  return { host, asked };
};

describe('modSummarizer', () => {
  it('asks haiku through $.model.complete with the summary prompt and a deadline under the flush wait', async () => {
    const { host, asked } = hostAnswering({ isAnswered: true, text: '  **依頼**: 要約 \n' });
    expect(await modSummarizer(host, () => 60_000)('材料')).toEqual(ok('**依頼**: 要約'));
    expect(asked).toEqual([{ model: 'haiku', prompt: summaryPrompt('材料'), timeoutMs: MOD_SUMMARIZE_TIMEOUT_MS }]);
  });

  it('cuts the deadline to what the flush has left', async () => {
    const { host, asked } = hostAnswering({ isAnswered: true, text: '要約' });
    await modSummarizer(host, () => 7_000)('材料');
    await modSummarizer(host, () => 20_001)('材料');
    expect(asked.map((request) => request.timeoutMs)).toEqual([7_000, MOD_SUMMARIZE_TIMEOUT_MS]);
  });

  it('asks nothing, and times out, once the flush has no time left', async () => {
    const { host, asked } = hostAnswering({ isAnswered: true, text: '要約' });
    expect([await modSummarizer(host, () => 0)('材料'), asked]).toEqual([err({ kind: 'timeout' }), []]);
    expect((await modSummarizer(host, () => 1)('材料')).ok).toBe(true);
  });

  it('stays inside the 30 s a headless run waits for the flush', () => {
    expect(MOD_SUMMARIZE_TIMEOUT_MS).toBe(20_000);
  });

  it('names a rejection that is not an Error by its text', async () => {
    expect(await modSummarizer(hostAnswering('closed').host, () => 60_000)('材料')).toEqual(err({ kind: 'failed', message: 'closed' }));
  });

  it.each<[string, Answer | Error, RunError]>([
    ['a blank answer', { isAnswered: true, text: ' \n ' }, { kind: 'failed', message: 'empty summary' }],
    ['a reply with no text', { isAnswered: false, reason: 'empty-reply' }, { kind: 'failed', message: 'empty summary' }],
    ['an API error', { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded' }, { kind: 'failed', message: 'api-error 529 overloaded' }],
    ['an API error with no response', { isAnswered: false, reason: 'api-error', status: null, error: 'unknown' }, { kind: 'failed', message: 'api-error none unknown' }],
    ['the deadline or an abort', { isAnswered: false, reason: 'aborted' }, { kind: 'timeout' }],
    ['a call the host refuses', new Error('HooksError: model unavailable'), { kind: 'failed', message: 'HooksError: model unavailable' }],
    // A later Claude Code may answer a reason this build does not name.
    ['a reason it does not know', JSON.parse('{"isAnswered":false,"reason":"refused"}') as Answer, { kind: 'failed', message: 'model: refused' }],
  ])('fails on %s, as the claude -p summarizer does', async (_name, answer, error) => {
    expect(await modSummarizer(hostAnswering(answer).host, () => 60_000)('材料')).toEqual(err(error));
  });
});
