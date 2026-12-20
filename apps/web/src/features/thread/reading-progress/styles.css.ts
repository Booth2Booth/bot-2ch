import { css } from '#styled/css';

/** Fixed at the top of the viewport over the page; it takes no space and lets clicks through. */
export const root = css({
  position: 'fixed',
  insetBlockStart: '0',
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

/** The count sits in the bottom corner: at the top it would cover the header's links on a narrow screen. */
export const label = css({
  position: 'fixed',
  insetBlockEnd: '3',
  insetInlineEnd: '3',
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
