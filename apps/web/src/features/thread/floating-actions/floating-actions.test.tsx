// @vitest-environment jsdom
import type { BoardSlug } from '@bot-2ch/domain/model';
import { act, cleanup } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackButton } from './index';

const App = () => <BackButton board={'news' as BoardSlug} />;

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe('BackButton across the server render', () => {
  it('is absent from the server HTML and appears after hydration in the installed app, without a mismatch', async () => {
    window.matchMedia = (query: string) => ({ matches: query === '(display-mode: standalone)', media: query }) as MediaQueryList;
    const html = renderToString(<App />);
    expect(html).toBe('');

    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = html;
    const onRecoverableError = vi.fn<(error: unknown) => void>();
    await act(async () => {
      hydrateRoot(root, <App />, { onRecoverableError });
    });

    expect(root.querySelector('button')?.getAttribute('aria-label')).toBe('戻る');
    expect(onRecoverableError).not.toHaveBeenCalled();
  });
});
