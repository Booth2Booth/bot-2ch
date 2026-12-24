import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UIFence } from './index';

// Node, no DOM: the Worker renders posts without window or document.
const DRAWN_AS_SVG: ReadonlySet<string> = new Set(['Line', 'Bar', 'Timeline', 'Callout', 'Pie', 'StackedBar', 'Scatter', 'Heatmap', 'Curve', 'BoxPlot', 'Interval', 'Sequence', 'Diagram', 'ER']);

describe('UIFence on the server', () => {
  it('runs without a DOM', () => {
    expect(typeof window).toBe('undefined');
  });

  it.each(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, kind] as const))('renders the %s example to HTML', (type, kind) => {
    const html = renderToString(<UIFence spec={JSON.stringify(kind.example)} />);

    expect(html).not.toContain('<pre');
    expect(html.includes('<svg')).toBe(DRAWN_AS_SVG.has(type));
  });
});

describe('UIFence passes xLabelAngle through to the time charts', () => {
  const turned = (type: 'Line' | 'Timeline') => {
    const example = UI_KIND_BY_TYPE[type].example;
    const root = example.elements[example.root];
    return JSON.stringify({ ...example, elements: { ...example.elements, [example.root]: { ...root, props: { ...(root?.props as object), xLabelAngle: 45 } } } });
  };

  it.each(['Line', 'Timeline'] as const)('turns the %s time labels 45°', (type) => {
    expect(renderToString(<UIFence spec={turned(type)} />)).toMatch(/transform="rotate\(-45 /);
  });
});
