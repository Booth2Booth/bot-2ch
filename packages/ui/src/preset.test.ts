// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { botUiPreset } from './preset';

describe('botUiPreset', () => {
  it('has a unique name', () => {
    expect(botUiPreset.name).toBe('bot-2ch-ui');
  });

  it('keeps keyframes under extend', () => {
    expect(Object.keys(botUiPreset.theme?.extend?.keyframes ?? {})).toEqual(expect.arrayContaining(['marchingAnts', 'borderBlink', 'pulse']));
    expect(botUiPreset.theme?.keyframes).toBeUndefined();
  });

  it('orders the layers: sticky < toast < popover < modal < modal content', () => {
    const zIndex = botUiPreset.theme?.tokens?.zIndex ?? {};
    const layers = ['base', 'sticky', 'toast', 'popover', 'modal', 'modalContent'].map((name) => Number(zIndex[name]?.value));

    expect(layers).toEqual([0, 10, 50, 100, 200, 201]);
  });

  it('ships the ring utility', () => {
    expect(botUiPreset.utilities?.extend?.ringInset?.className).toBe('ring-inset');
  });
});

// WCAG 2.1 contrast of oklch() colour tokens: OKLab -> linear sRGB (clamped) -> relative luminance.
const luminance = (oklch: string): number => {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(oklch);
  if (match === null) throw new Error(`not an oklch() token: ${oklch}`);
  const [l, c, h] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180];
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
  const cube = (v: number) => v ** 3;
  const L = cube(l + 0.3963377774 * a + 0.2158037573 * b);
  const M = cube(l - 0.1055613458 * a - 0.0638541728 * b);
  const S = cube(l - 0.0894841775 * a - 1.291485548 * b);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const red = clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S);
  const green = clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S);
  const blue = clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const contrast = (fg: string, bg: string): number => {
  const [x, y] = [luminance(fg), luminance(bg)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

type ColorGroup = { readonly [key: string]: { readonly value: string } | undefined };
const colors = botUiPreset.theme?.semanticTokens?.colors as unknown as {
  readonly bg: ColorGroup;
  readonly bbs: ColorGroup;
  readonly text: ColorGroup;
  readonly chart: { readonly series: ColorGroup; readonly heat: ColorGroup };
  readonly state: ColorGroup;
  readonly danger: ColorGroup;
  readonly accent: ColorGroup;
};
const value = (group: ColorGroup, key: string): string => group[key]?.value ?? '';

describe('BBS colour tokens', () => {
  const foregrounds = ['name', 'trip', 'quote', 'anchor', 'link', 'linkVisited', 'deleted'];
  const backgrounds = ['canvas', 'surface', 'elevated'];

  it('measures contrast like WCAG (white on black is 21:1, a grey step is not AA)', () => {
    expect(contrast('oklch(1 0 0)', 'oklch(0 0 0)')).toBeCloseTo(21, 1);
    expect(contrast(value(colors.bg, 'muted'), value(colors.bg, 'canvas'))).toBeLessThan(4.5);
  });

  it.each(foregrounds.flatMap((fg) => backgrounds.map((bg) => [fg, bg] as const)))('bbs.%s is AA on bg.%s', (fg, bg) => {
    expect(contrast(value(colors.bbs, fg), value(colors.bg, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps text.primary AA on the anchor target background', () => {
    expect(contrast(value(colors.text, 'primary'), value(colors.bbs, 'targetBg'))).toBeGreaterThanOrEqual(4.5);
  });
});

// OKLab distance between two oklch() tokens (the ΔEok that CSS Color 4 uses for "how different two colours look").
const distance = (x: string, y: string): number => {
  const lab = (oklch: string): readonly [number, number, number] => {
    const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(oklch);
    if (match === null) throw new Error(`not an oklch() token: ${oklch}`);
    const hue = (Number(match[3]) * Math.PI) / 180;
    return [Number(match[1]), Number(match[2]) * Math.cos(hue), Number(match[2]) * Math.sin(hue)];
  };
  const [a, b] = [lab(x), lab(y)];
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
};

describe('chart series colours', () => {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const series = (key: string): string => value(colors.chart.series, key);
  const pairs = keys.flatMap((a, i) => keys.slice(i + 1).map((b) => [a, b] as const));

  it('defines exactly eight series', () => {
    expect(Object.keys(colors.chart.series)).toEqual(keys);
  });

  it.each(keys.flatMap((key) => ['canvas', 'surface', 'elevated'].map((bg) => [key, bg] as const)))('chart.series.%s is 3:1 (WCAG non-text) on bg.%s', (key, bg) => {
    expect(contrast(series(key), value(colors.bg, bg))).toBeGreaterThanOrEqual(3);
  });

  // 0.1 ΔEok keeps the closest pair of hues apart by more than the width of a thin line on a dark ground.
  it.each(pairs)('chart.series.%s and chart.series.%s differ by at least 0.1 ΔEok', (a, b) => {
    expect(distance(series(a), series(b))).toBeGreaterThanOrEqual(0.1);
  });
});

// The fence fallback and the chart frame put xs (12px) text in text.muted and text.secondary on these grounds.
describe('small secondary text', () => {
  it.each(['muted', 'secondary'].flatMap((fg) => ['canvas', 'surface', 'elevated'].map((bg) => [fg, bg] as const)))('text.%s is AA (4.5:1) on bg.%s', (fg, bg) => {
    expect(contrast(value(colors.text, fg), value(colors.bg, bg))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('StatTile delta colours', () => {
  it.each([
    ['state.on', (): string => value(colors.state, 'on')],
    ['danger.base', (): string => value(colors.danger, 'base')],
    ['text.secondary', (): string => value(colors.text, 'secondary')],
  ])('%s is AA text on bg.surface', (_name, token) => {
    expect(contrast(token(), value(colors.bg, 'surface'))).toBeGreaterThanOrEqual(4.5);
  });
});

// apps/web's notification bell: the warning icon in its popover (bg.elevated) and the bell's dot in the header (bg.canvas).
describe('notification icon colours', () => {
  it.each(['elevated', 'canvas'])('danger.base is 3:1 (WCAG non-text) on bg.%s', (bg) => {
    expect(contrast(value(colors.danger, 'base'), value(colors.bg, bg))).toBeGreaterThanOrEqual(3);
  });
});

// The same value as the upstream design system: hint text on a hovered row, and errors on a popover.
describe('text on raised surfaces', () => {
  it.each([
    ['text.muted', 'muted', (): string => value(colors.text, 'muted')],
    ['danger.base', 'elevated', (): string => value(colors.danger, 'base')],
    ['danger.base', 'muted', (): string => value(colors.danger, 'base')],
  ])('%s is AA on bg.%s', (_name, bg, token) => {
    expect(contrast(token(), value(colors.bg, bg))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Badge and Callout tones', () => {
  it.each([
    ['neutral badge', (): readonly [string, string] => [value(colors.text, 'secondary'), value(colors.bg, 'muted')]],
    ['accent badge', (): readonly [string, string] => [value(colors.accent, 'base'), value(colors.accent, 'muted')]],
    ['ok badge and callout', (): readonly [string, string] => [value(colors.text, 'primary'), value(colors.state, 'onSubtle')]],
    ['danger badge', (): readonly [string, string] => [value(colors.danger, 'base'), value(colors.danger, 'subtle')]],
    ['info callout', (): readonly [string, string] => [value(colors.text, 'primary'), value(colors.accent, 'subtle')]],
    ['danger callout', (): readonly [string, string] => [value(colors.text, 'primary'), value(colors.danger, 'subtle')]],
  ])('%s text is AA on its ground', (_name, pair) => {
    const [fg, bg] = pair();
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

// Values written on the chart fills (Pie, StackedBar, Heatmap) are 12px text.
describe('text on chart fills', () => {
  it.each(['1', '2', '3', '4', '5', '6', '7', '8'])('text.onAccent is AA on chart.series.%s', (key) => {
    expect(contrast(value(colors.text, 'onAccent'), value(colors.chart.series, key))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['1', 'primary'],
    ['2', 'primary'],
    ['3', 'primary'],
    ['4', 'onAccent'],
    ['5', 'onAccent'],
  ])('chart.heat.%s carries text.%s', (key, text) => {
    expect(contrast(value(colors.text, text), value(colors.chart.heat, key))).toBeGreaterThanOrEqual(4.5);
  });

  it('gets lighter with every heat level, by at least 0.08 ΔEok, starting above the surface', () => {
    const levels = [value(colors.bg, 'surface'), ...['1', '2', '3', '4', '5'].map((key) => value(colors.chart.heat, key))];
    for (const [index, level] of levels.entries()) {
      const next = levels[index + 1];
      if (next === undefined) continue;
      expect(luminance(next)).toBeGreaterThan(luminance(level));
      expect(distance(level, next)).toBeGreaterThanOrEqual(0.08);
    }
  });
});

describe('a selected segment (accent.base fill)', () => {
  it('is 3:1 against the canvas an unselected one shows, and its icon and underline 4.5:1 against the fill', () => {
    expect(contrast(value(colors.accent, 'base'), value(colors.bg, 'canvas'))).toBeGreaterThanOrEqual(3);
    expect(contrast(value(colors.text, 'onAccent'), value(colors.accent, 'base'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('an icon button', () => {
  const surfaces = ['canvas', 'surface', 'elevated'] as const;

  it.each([
    ['at rest', 'text', 'secondary'],
    ['pending', 'text', 'muted'],
    ['a toggle that is on, and the bar of the open page', 'accent', 'base'],
    ['a warning', 'danger', 'base'],
  ] as const)('%s is 3:1 (WCAG 1.4.11) on every surface it lies on', (_what, family, name) => {
    for (const surface of surfaces) expect(contrast(value(colors[family], name), value(colors.bg, surface))).toBeGreaterThanOrEqual(3);
  });

  it('is 3:1 on its own hover and pressed fills', () => {
    for (const fill of ['muted', 'hover']) expect(contrast(value(colors.text, 'primary'), value(colors.bg, fill))).toBeGreaterThanOrEqual(3);
  });
});

describe('sizes', () => {
  it('has the px sizes of naporin0624/ui, which its smaller root font size does not shrink', () => {
    const sizes = botUiPreset.theme?.tokens?.sizes ?? {};
    expect(sizes['tap']?.value).toBe('44px');
    expect(sizes['targetMin']?.value).toBe('24px');
    expect(sizes['gridButton']?.value).toBe('28px');
    expect(sizes['dialogWidth']?.value).toBe('448px');
  });

  it('keeps only the rows of a list and the floating buttons larger under a finger', () => {
    expect(botUiPreset.theme?.semanticTokens?.sizes).toEqual({
      listRow: { value: { base: '{sizes.tap}', _finePointer: '2rem' } },
      floatingButton: { value: { base: '36px', _finePointer: '{sizes.gridButton}' } },
    });
    expect(botUiPreset.conditions?.extend).toEqual({ finePointer: '@media (pointer: fine)' });
  });

  it('has no text under 12px but under a mouse, where the two smallest are those of naporin0624/ui', () => {
    expect(botUiPreset.theme?.semanticTokens?.fontSizes).toEqual({
      '2xs': { value: { base: '{fontSizes.sm}', _finePointer: '0.625rem' } },
      xs: { value: { base: '{fontSizes.sm}', _finePointer: '0.6875rem' } },
    });
    // The smallest of the others is 12.2px at the 15px root.
    expect(botUiPreset.theme?.tokens?.fontSizes).toEqual({
      sm: { value: '0.8125rem' },
      base: { value: '0.9375rem' },
      lg: { value: '1.125rem' },
      xl: { value: '1.5rem' },
    });
  });

  it('sets the root to 15px of the browser default of 16px, as a share of it: a reader who set a larger one keeps it', () => {
    expect(botUiPreset.globalCss).toHaveProperty('html', { fontSize: '93.75%', lineHeight: '1.6' });
  });
});

it('has one scrim behind every dialog', () => {
  expect(value(colors.bg, 'scrim')).toBe('oklch(0 0 0 / 0.6)');
});
