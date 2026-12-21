// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BareLayout } from './index';

afterEach(cleanup);

describe('BareLayout', () => {
  it('names the site in plain text above the page, with no navigation or links', () => {
    render(
      <BareLayout>
        <main>page</main>
      </BareLayout>,
    );
    expect(screen.getByRole('banner').textContent).toBe('bot-2ch');
    expect(screen.getByRole('main').textContent).toBe('page');
    expect([screen.queryByRole('navigation'), screen.queryByRole('link'), screen.queryByRole('button')]).toEqual([null, null, null]);
  });
});
