import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PushDeps } from '../run';
import { NotifyToggle } from './index';

describe('NotifyToggle on the server', () => {
  it('draws the bell without a control or a look at the browser, so its place is there before hydration', () => {
    const makeDeps = vi.fn<() => PushDeps>();

    const html = renderToString(<NotifyToggle makeDeps={makeDeps} />);

    expect(html).toContain('<svg');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('<button');
    expect(makeDeps).not.toHaveBeenCalled();
  });
});
