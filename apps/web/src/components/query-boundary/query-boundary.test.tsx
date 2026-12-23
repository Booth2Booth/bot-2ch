// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../features/api/client';
import { createQueryClient } from '../../features/api/query-client';
import { QueryBoundary } from './index';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NO_KEYS: readonly unknown[] = [];

const failWith = (error: Error): string => {
  const Failing = (): never => {
    throw error;
  };
  render(
    <QueryClientProvider client={createQueryClient()}>
      <QueryBoundary fallback={null} resetKeys={NO_KEYS}>
        <Failing />
      </QueryBoundary>
    </QueryClientProvider>,
  );
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  return document.querySelector('pre')?.textContent.trim() ?? '';
};

describe('QueryBoundary', () => {
  it('names only the wait when the server refused the read', () => {
    expect(failWith(new ApiError(429, 'RATE_LIMITED', 60))).toBe('読み込みが多すぎます。1 分ほど待ってから、もう一度読み込んでください。');
  });

  it('prints any other failure as it is', () => {
    expect(failWith(new ApiError(503, 'STORAGE_UNAVAILABLE'))).toMatch(/^API request failed: 503 STORAGE_UNAVAILABLE\n\nApiError: API request failed/);
  });
});
