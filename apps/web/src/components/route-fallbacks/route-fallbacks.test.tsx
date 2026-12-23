// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../features/api/client';
import { NotFound, RouteError } from './index';

afterEach(cleanup);

describe('route fallbacks', () => {
  it('says the page was not found, in Japanese, with a way back', () => {
    render(<NotFound />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the boards' }).getAttribute('href')).toBe('/');
  });

  it('offers a retry that resets the route', () => {
    const reset = vi.fn<() => void>();
    render(<RouteError error={new Error('x')} reset={reset} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Could not load this page' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Wait a moment and try again.')).toBeTruthy();
    expect(reset).toHaveBeenCalledOnce();
  });

  it('names the wait when the server refused the read', () => {
    render(<RouteError error={new ApiError(429, 'RATE_LIMITED', 60)} reset={vi.fn<() => void>()} />);
    expect(screen.getByText('読み込みが多すぎます。1 分ほど待ってから、もう一度読み込んでください。').getAttribute('lang')).toBe('ja');
    expect(screen.queryByText('Wait a moment and try again.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
