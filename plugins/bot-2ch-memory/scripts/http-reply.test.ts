import { describe, expect, it, vi } from 'vitest';

import { dropBody } from './http-reply.ts';
import type { HttpReply } from './platform.ts';

const reply = (body: HttpReply['body']): HttpReply => ({ status: 403, ok: false, headers: { get: () => null }, text: async () => '', body });

const settled = async (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('dropBody', () => {
  it('cancels the body of an answer dropped unread', () => {
    const cancel = vi.fn<() => Promise<void>>(async () => undefined);
    dropBody(reply({ cancel }));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('swallows a cancel that rejects, leaving no unhandled rejection', async () => {
    const unhandled = vi.fn<(reason: unknown) => void>();
    process.on('unhandledRejection', unhandled);
    try {
      dropBody(reply({ cancel: async () => Promise.reject(new Error('stream is locked')) }));
      await settled();
      await settled();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('does not wait for a cancel that never settles', () => {
    expect(dropBody(reply({ cancel: async () => new Promise<void>(() => undefined) }))).toBeUndefined();
  });

  it('leaves an answer without a body alone', () => {
    expect(() => {
      dropBody(reply(null));
      dropBody(reply(undefined));
    }).not.toThrow();
  });
});
