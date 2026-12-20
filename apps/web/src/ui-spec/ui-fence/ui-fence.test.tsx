import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UIFence } from './index';

// Node, no DOM: the Worker renders posts without window or document.
const CHARTS: ReadonlySet<string> = new Set(['Line', 'Bar', 'Timeline']);

describe('UIFence on the server', () => {
  it('runs without a DOM', () => {
    expect(typeof window).toBe('undefined');
  });

  it.each(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, kind] as const))('renders the %s example to HTML', (type, kind) => {
    const html = renderToString(<UIFence spec={JSON.stringify(kind.example)} />);

    expect(html).not.toContain('<pre');
    expect(html.includes('<svg')).toBe(CHARTS.has(type));
  });
});
