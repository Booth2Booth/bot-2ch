import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import * as icons from './index';

const all = Object.entries(icons);

describe('icons', () => {
  it.each(all)('%s is hidden from assistive tech, 12 px unless asked, and drawn with square caps', async (_name, Icon) => {
    const { container } = await render(
      <>
        <Icon />
        <Icon size={16} />
      </>,
    );
    const [dense, large] = container.querySelectorAll('svg');
    expect([dense, large].map((svg) => svg?.getBoundingClientRect().width)).toEqual([12, 16]);
    expect([dense?.getAttribute('aria-hidden'), dense?.getAttribute('focusable')]).toEqual(['true', 'false']);
    // A filled glyph has no stroke to cap.
    const caps = dense?.getAttribute('stroke') === 'none' ? [undefined, undefined] : ['square', 'miter'];
    expect(['stroke-linecap', 'stroke-linejoin'].map((name) => dense?.getAttribute(name) ?? undefined)).toEqual(caps);
  });

  it('tells the three bells apart by shape', async () => {
    const { container } = await render(
      <>
        <icons.BellOnIcon />
        <icons.BellOffIcon />
        <icons.BellBlockedIcon />
      </>,
    );
    const shapes = [...container.querySelectorAll('svg')].map((svg) => svg.innerHTML);
    expect(new Set(shapes).size).toBe(3);
  });

  it('draws a topic apart from a move', async () => {
    const { container } = await render(
      <>
        <icons.TopicIcon />
        <icons.MoveIcon />
      </>,
    );
    const [topic, move] = container.querySelectorAll('svg');
    expect(topic?.innerHTML).not.toBe(move?.innerHTML);
  });
});
