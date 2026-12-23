import { describe, expect, it } from 'vitest';
import { apiErrorAdapter } from './api-error-adapter';
import { ApiError } from './client';

describe('apiErrorAdapter', () => {
  it('takes ApiErrors only', () => {
    expect(apiErrorAdapter.key).toBe('ApiError');
    expect(apiErrorAdapter.test(new ApiError(404, 'THREAD_NOT_FOUND'))).toBe(true);
    expect(apiErrorAdapter.test(new Error('x'))).toBe(false);
  });

  it.each([new ApiError(429, 'RATE_LIMITED', 60), new ApiError(404, 'THREAD_NOT_FOUND')])('brings %s to the browser with its status, code and wait', (error) => {
    const sent = apiErrorAdapter.toSerializable(error);
    const received = apiErrorAdapter.fromSerializable(structuredClone(sent));

    expect(received).toBeInstanceOf(ApiError);
    expect(received).toMatchObject({ status: error.status, code: error.code, retryAfterSeconds: error.retryAfterSeconds, message: error.message });
  });
});
