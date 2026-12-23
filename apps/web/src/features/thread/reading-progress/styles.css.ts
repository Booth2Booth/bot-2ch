import { css } from '#styled/css';

/** Fixed at the top of the viewport over the page; it takes no space and lets clicks through. */
export const root = css({
  position: 'fixed',
  insetBlockStart: '[env(safe-area-inset-top)]',
  insetInline: '0',
  zIndex: 'sticky',
  pointerEvents: 'none',
});

export const track = css({
  height: '[3px]',
  bg: 'border.default',
  overflow: 'hidden',
});

/** Scaled by `--reading-progress` (0..1); transform keeps a scroll from laying the page out again. */
export const fill = css({
  height: 'full',
  bg: 'accent.base',
  transformOrigin: 'left',
  transform: '[scaleX(var(--reading-progress, 0))]',
  transition: '[transform 120ms ease-out]',
  _motionReduce: { transition: '[none]' },
});

/** The count sits left of 最新へ in the bottom corner, level with its middle. */
export const label = css({
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) + token(sizes.floatingButton) / 2 + env(safe-area-inset-bottom))]',
  transform: '[translateY(50%)]',
  insetInlineEnd: '[calc(token(spacing.3) + token(sizes.floatingButton) + token(spacing.2) + env(safe-area-inset-right))]',
  paddingInline: '2',
  paddingBlock: '[2px]',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  bg: 'bg.surface',
  color: 'text.secondary',
  fontSize: 'xs',
  fontVariantNumeric: 'tabular-nums',
});
