// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDetachOnUnmount } from './use-detach-on-unmount';

/** Past the microtask the cleanup waits for. */
const settle = async (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const mount = (strict: boolean) => {
  const dispatch = vi.fn<(event: { readonly kind: 'detached' }) => void>();
  const hook = renderHook(() => useDetachOnUnmount(dispatch), { reactStrictMode: strict });
  return { dispatch, hook };
};

afterEach(cleanup);

describe.each([
  ['a plain root', false],
  ['StrictMode', true],
])('useDetachOnUnmount under %s', (_name, strict) => {
  it('says nothing while the component stays, a remount of StrictMode included', async () => {
    const { dispatch, hook } = mount(strict);
    hook.rerender();

    await settle();

    expect(dispatch).not.toHaveBeenCalled();
  });

  it('dispatches one detached once the component is gone', async () => {
    const { dispatch, hook } = mount(strict);
    await settle();

    hook.unmount();
    await settle();

    expect(dispatch.mock.calls).toEqual([[{ kind: 'detached' }]]);
  });

  it('tells the dispatch it was given last, and neither one while it stays', async () => {
    const first = vi.fn<(event: { readonly kind: 'detached' }) => void>();
    const last = vi.fn<(event: { readonly kind: 'detached' }) => void>();
    const hook = renderHook((dispatch) => useDetachOnUnmount(dispatch), { initialProps: first, reactStrictMode: strict });
    hook.rerender(last);
    await settle();
    expect([first.mock.calls, last.mock.calls]).toEqual([[], []]);

    hook.unmount();
    await settle();

    expect([first.mock.calls, last.mock.calls]).toEqual([[], [[{ kind: 'detached' }]]]);
  });
});
