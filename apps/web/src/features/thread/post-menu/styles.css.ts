import { css } from '#styled/css';

/** Low-key next to the header, 32 px to press (over the 24 px of WCAG 2.5.8). */
export const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: '0',
  width: '[2rem]',
  height: '[2rem]',
  borderRadius: 'md',
  bg: 'transparent',
  color: 'text.muted',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.hover', color: 'text.primary' },
  '&[data-pressed]': { bg: 'bg.hover', color: 'text.primary' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
});

export const popover = css({
  bg: 'bg.elevated',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'md',
  boxShadow: 'lg',
});

export const menu = css({
  padding: '1',
  outline: 'none',
});

export const item = css({
  display: 'flex',
  alignItems: 'center',
  minHeight: '[2.5rem]',
  paddingInline: '3',
  borderRadius: 'sm',
  color: 'text.primary',
  fontSize: 'sm',
  // Near the right edge the popover shrinks to fit; the one item stays on one line.
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  outline: 'none',
  '&[data-focused]': { bg: 'bg.hover' },
});
