import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToReadableStream } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../styles.css';
import { UIFence } from './index';

const streamHTML = async (spec: string): Promise<string> => {
  const stream = await renderToReadableStream(<UIFence spec={spec} />);
  await stream.allReady;
  return new Response(stream).text();
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('every ui kind', () => {
  it.each(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, JSON.stringify(kind.example)] as const))('hydrates the server HTML of the %s example without a mismatch', async (_type, spec) => {
    // React's dev build warns that this page holds the server's and the browser's renderer at once.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onRecoverableError = vi.fn<(error: unknown) => void>();
    const container = document.createElement('div');
    container.innerHTML = await streamHTML(spec);
    document.body.appendChild(container);
    const text = container.textContent;

    const root = await act(async () => hydrateRoot(container, <UIFence spec={spec} />, { onRecoverableError }));

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(text).not.toBe('');
    expect(container.textContent).toBe(text);
    expect(container.textContent).not.toContain('表示できませんでした');
    await act(async () => root.unmount());
    container.remove();
  });
});
