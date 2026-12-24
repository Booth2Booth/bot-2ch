// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { SearchForm, SearchResults } from './index';

afterEach(cleanup);

describe('SearchForm', () => {
  it('names the search box once, by its visible label', () => {
    render(<SearchForm query="" onSearch={vi.fn<(query: string) => void>()} />);

    expect(screen.getByRole('searchbox', { name: 'Keywords' })).toBeTruthy();
  });
});

describe('SearchResults', () => {
  const NOTE = 'Older posts were not searched.';

  it.each([
    ['nothing more when every post was looked at', {}, false],
    ['that older posts were not searched when it stopped', { searchedFrom: 7 }, true],
  ])('says %s', async (_name, said, expected) => {
    const client = createApiClient(async () => new Response(JSON.stringify({ hits: [], nextCursor: null, ...said }), { headers: { 'content-type': 'application/json' } }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ApiClientProvider client={client}>
          <Suspense>
            <SearchResults query="abc" />
          </Suspense>
        </ApiClientProvider>
      </QueryClientProvider>,
    );

    await screen.findByText('No results.');
    expect(screen.queryByText(NOTE) !== null).toBe(expected);
  });
});
