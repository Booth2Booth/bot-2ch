import type { Register } from 'claude-code';

import { createModMemory, type ModMemory } from '../scripts/mod-memory.ts';

// One memory per module instance: a reload runs register again and starts over, as the plan allows.
let memory: ModMemory | null = null;

// Only wiring: every decision is in scripts/mod-memory.ts, and none of its calls rejects, so each hook goes on to next(e).
export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    memory ??= createModMemory($, options);
    await memory.sessionStart();
    return next(e);
  });
  on('prompt.context', async ($, e, next) => {
    memory ??= createModMemory($, options);
    const answer = await next(e);
    return { ...answer, blocks: await memory.promptContext(answer.blocks) };
  });
  on('prompt.submit', async ($, e, next) => {
    memory ??= createModMemory($, options);
    const result = await next(e);
    await memory.promptSubmit(e);
    return result;
  });
  on('tool.call', async ($, e, next) => {
    memory ??= createModMemory($, options);
    const result = await next(e);
    await memory.toolCall(e);
    return result;
  });
  on('turn.complete', async ($, e, next) => {
    memory ??= createModMemory($, options);
    const result = await next(e);
    await memory.turnComplete(e);
    return result;
  });
};
