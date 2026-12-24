import type { ReactNode } from 'react';
import { ToggleButton } from 'react-aria-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
import { HistoryIcon, HotIcon, ShareIcon } from '../icons';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';
import { IconButton, iconButton, iconButtonRow } from './index';

/** Windows High Contrast, which only Chromium can be told to act: backgrounds go, borders and outlines stay. */
const forcedColors = async (active: boolean): Promise<void> => {
  await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: active ? 'active' : 'none' }] });
  await expect.poll(() => matchMedia('(forced-colors: active)').matches).toBe(active);
};

const touch = async (enabled: boolean): Promise<void> => {
  await cdp().send('Emulation.setTouchEmulationEnabled', { enabled });
  await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(enabled);
};

const button = (name = '共有') => page.getByRole('button', { name, exact: true });
const styleOf = (name?: string, pseudo?: string) => getComputedStyle(button(name).element(), pseudo);
const sideOf = (element: Element): readonly number[] => {
  const { width, height } = element.getBoundingClientRect();
  return [width, height];
};
/** What the fill paints: the content box, by background-clip. */
const paintedSide = (element: Element): number => {
  const style = getComputedStyle(element);
  expect(style.backgroundClip).toBe('content-box');
  return element.getBoundingClientRect().width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
};

const renderOne = (props: Partial<Parameters<typeof IconButton>[0]> = {}) =>
  render(
    <>
      <button type="button">前</button>
      <IconButton aria-label="共有" {...props}>
        {props.children ?? <ShareIcon />}
      </IconButton>
    </>,
  );

afterEach(async () => touch(false));

describe('IconButton', () => {
  it.each([
    [undefined, 24, 44],
    ['sm', 24, 44],
    ['md', 24, 44],
    ['lg', 28, 44],
  ] as const)('%s is a %i px box under a mouse, and keeps it inside a %i px target under a finger', async (size, box, target) => {
    await renderOne({ size });
    const element = button().element();
    expect([sideOf(element), paintedSide(element)]).toEqual([[box, box], box]);

    await touch(true);

    expect([sideOf(element), paintedSide(element)]).toEqual([[target, target], box]);
  });

  it.each([
    [undefined, 14, 16],
    ['sm', 14, 16],
    ['md', 14, 16],
    ['lg', 16, 18],
  ] as const)('%s draws its icon %i px wide under a mouse and %i px under a finger, in the middle of the box', async (size, mouse, finger) => {
    await renderOne({ size });
    const icon = button().element().querySelector('svg');
    if (icon === null) throw new Error('no icon');
    const middles = () => [button().element(), icon].map((one) => one.getBoundingClientRect()).map(({ x, y, width, height }) => [x + width / 2, y + height / 2]);
    expect(sideOf(icon)).toEqual([mouse, mouse]);
    expect(middles()[0]).toEqual(middles()[1]);

    await touch(true);

    expect(sideOf(icon)).toEqual([finger, finger]);
    expect(middles()[0]).toEqual(middles()[1]);
  });

  it('leaves the size of an icon that asks for one', async () => {
    await renderOne({ size: 'lg', children: <ShareIcon size={16} /> });
    await touch(true);
    expect(button().element().querySelector('svg')?.getBoundingClientRect().width).toBe(16);
  });

  it('has no border and no fill at rest, and draws its icon in text.secondary', async () => {
    await renderOne();
    const style = styleOf();
    expect([style.borderTopWidth, style.backgroundColor, style.color]).toEqual(['0px', 'rgba(0, 0, 0, 0)', tokenColor('--colors-text-secondary')]);
  });

  it('fills with bg.muted and turns text.primary on hover', async () => {
    await renderOne();
    await userEvent.hover(page.getByRole('button', { name: '前' }));
    await userEvent.hover(button());
    await expect.poll(() => [styleOf().backgroundColor, styleOf().color]).toEqual([tokenColor('--colors-bg-muted'), tokenColor('--colors-text-primary')]);
  });

  it('is dimmed with the progress cursor while pending, and keeps the focus', async () => {
    await renderOne({ isPending: true });
    button().element().focus();
    await expect.element(button()).toHaveFocus();
    await expect.poll(() => styleOf().color).toBe(tokenColor('--colors-text-muted'));
    expect(styleOf().cursor).toBe('progress');
  });

  it('is half as strong and says so with its cursor when disabled', async () => {
    await renderOne({ isDisabled: true });
    expect([styleOf().opacity, styleOf().cursor]).toEqual(['0.5', 'not-allowed']);
  });

  it('says its tooltip on keyboard focus only when it has one', async () => {
    await renderOne({ tooltip: '共有する' });
    page.getByRole('button', { name: '前' }).element().focus();
    await userEvent.tab();
    await expect.element(page.getByRole('tooltip')).toHaveTextContent('共有する');
    await expect.element(button()).toHaveAccessibleName('共有');
  });

  it('draws one ring 3 px around the box it paints, under a mouse and under a finger', async () => {
    await renderOne();
    await userEvent.tab();
    await userEvent.tab();
    await expect.element(button()).toHaveFocus();
    expect([styleOf(undefined, '::after').animationName, styleOf().outlineStyle, styleOf(undefined, '::after').top]).toEqual(['marchingAnts', 'none', '-3px']);

    await touch(true);

    // 10 px of padding around the 24 px box, less the 3 px.
    expect(styleOf(undefined, '::after').top).toBe('7px');
  });
});

describe('IconButton with aria-disabled, which stays focusable', () => {
  const look = async () => {
    await Promise.all(
      button()
        .element()
        .getAnimations()
        .map(async (one) => one.finished),
    );
    return [styleOf().backgroundColor, styleOf().color];
  };
  const atRest = () => ['rgba(0, 0, 0, 0)', tokenColor('--colors-text-secondary')];

  it('does not light up on hover', async () => {
    await renderOne({ variant: 'outline', 'aria-disabled': 'true' });
    await userEvent.hover(page.getByRole('button', { name: '前' }));
    await userEvent.hover(button());
    await expect.element(button()).toHaveAttribute('data-hovered', 'true');
    expect(await look()).toEqual(atRest());
  });

  it('does not light up while pressed', async () => {
    await renderOne({ variant: 'outline', 'aria-disabled': 'true' });
    const pointer = { bubbles: true, pointerType: 'touch', pointerId: 2, isPrimary: true };
    button()
      .element()
      .dispatchEvent(new PointerEvent('pointerdown', { ...pointer, cancelable: true, button: 0, width: 10, height: 10 }));
    await expect.element(button()).toHaveAttribute('data-pressed', 'true');
    expect(await look()).toEqual(atRest());
    button().element().dispatchEvent(new PointerEvent('pointercancel', pointer));
  });
});

describe('the fills under a finger', () => {
  it('stay in the box while the button is pressed', async () => {
    await touch(true);
    await renderOne();
    const element = button().element();
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 2, isPrimary: true, button: 0, width: 10, height: 10 }));
    await expect.element(button()).toHaveAttribute('data-pressed', 'true');
    await expect.poll(() => styleOf().backgroundColor).toBe(tokenColor('--colors-bg-hover'));
    expect(paintedSide(element)).toBe(24);
    element.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch', pointerId: 2, isPrimary: true }));
  });

  it('stay in the box of a selected segment', async () => {
    await touch(true);
    await render(
      <ToggleButton className={iconButton({ size: 'lg', selected: 'fill' })} aria-label="切替" isSelected>
        <HotIcon size={14} />
      </ToggleButton>,
    );
    expect([styleOf('切替').backgroundColor, paintedSide(button('切替').element())]).toEqual([tokenColor('--colors-accent-base'), 28]);
  });
});

describe('iconButton on other controls', () => {
  const Toggle = ({ selected, isSelected, children }: { readonly selected?: 'fill'; readonly isSelected: boolean; readonly children: ReactNode }) => (
    <ToggleButton className={iconButton({ size: 'lg', selected })} aria-label="切替" isSelected={isSelected}>
      {children}
    </ToggleButton>
  );

  it('tints a selected toggle', async () => {
    await render(
      <>
        <button type="button">前</button>
        <Toggle isSelected>
          <HotIcon />
        </Toggle>
      </>,
    );
    // An earlier test may have left the mouse where the toggle is drawn.
    await userEvent.hover(page.getByRole('button', { name: '前' }));
    await expect.poll(() => [styleOf('切替').color, styleOf('切替').backgroundColor]).toEqual([tokenColor('--colors-accent-base'), 'rgba(0, 0, 0, 0)']);
  });

  it('fills a selected segment and marks it with a bar, also while it is hovered', async () => {
    await render(
      <>
        <button type="button">前</button>
        <Toggle selected="fill" isSelected>
          <HotIcon />
        </Toggle>
      </>,
    );
    const looks = () => [styleOf('切替').backgroundColor, styleOf('切替').color, styleOf('切替', '::before').content, styleOf('切替', '::before').borderBottomWidth];
    const selected = [tokenColor('--colors-accent-base'), tokenColor('--colors-text-on-accent'), '""', '2px'];
    expect(looks()).toEqual(selected);
    await userEvent.hover(page.getByRole('button', { name: '前' }));
    await userEvent.hover(button('切替'));
    await expect.element(button('切替')).toHaveAttribute('data-hovered', 'true');
    expect(looks()).toEqual(selected);
  });

  it('marks the selected segment with a line that forced colours keep, and no other', async () => {
    await render(
      <>
        <Toggle selected="fill" isSelected>
          <HotIcon />
        </Toggle>
        <ToggleButton className={iconButton({ size: 'lg', selected: 'fill' })} aria-label="他" isSelected={false}>
          <HistoryIcon />
        </ToggleButton>
      </>,
    );
    await forcedColors(true);
    try {
      const line = styleOf('切替', '::before');
      expect([line.borderBottomStyle, line.borderBottomWidth]).toEqual(['solid', '2px']);
      expect(line.borderBottomColor).not.toBe(getComputedStyle(document.body).backgroundColor);
      expect(line.borderBottomColor).not.toBe(styleOf('切替').backgroundColor);
      expect(styleOf('他', '::before').content).toBe('none');
    } finally {
      await forcedColors(false);
    }
  });
});

describe('iconButtonRow', () => {
  const NAMES = ['一', '二', '三'];
  const renderRow = (onPress?: (name: string) => void) =>
    render(
      <div data-testid="row" className={iconButtonRow({ size: 'lg', edge: 'end' })}>
        {NAMES.map((name) => (
          <IconButton key={name} size="lg" aria-label={name} onPress={() => onPress?.(name)}>
            <ShareIcon />
          </IconButton>
        ))}
      </div>,
    );
  const boxes = () => NAMES.map((name) => button(name).element().getBoundingClientRect());

  it('packs the buttons spacing.1 apart under a mouse', async () => {
    await renderRow();
    const [first, second, third] = boxes();
    expect([(second?.left ?? 0) - (first?.right ?? 0), (third?.left ?? 0) - (second?.right ?? 0)]).toEqual([3.75, 3.75]);
  });

  it('lets the targets meet without overlapping under a finger, and keeps the last box on the edge', async () => {
    await touch(true);
    await renderRow();
    const [first, second, third] = boxes();
    expect([(second?.left ?? 0) - (first?.right ?? 0), (third?.left ?? 0) - (second?.right ?? 0)]).toEqual([0, 0]);
    const row = page.getByTestId('row').element();
    expect(getComputedStyle(row).marginRight).toBe('-8px');
  });

  it('presses the button whose target was hit, near its edge', async () => {
    await touch(true);
    const handlePress = vi.fn<(name: string) => void>();
    await renderRow(handlePress);
    await userEvent.click(button('二'), { position: { x: 2, y: 2 } });
    await userEvent.click(button('二'), { position: { x: 42, y: 42 } });
    expect(handlePress.mock.calls).toEqual([['二'], ['二']]);
  });
});
