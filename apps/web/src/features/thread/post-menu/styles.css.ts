import { css } from '#styled/css';

/** Low-key next to the header: 32 px under a mouse, 44 px under a finger. */
export const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: '0',
  width: 'control',
  height: 'control',
  borderRadius: 'md',
  bg: 'transparent',
  color: 'text.muted',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.muted', color: 'text.primary' },
  '&[data-pressed]': { bg: 'bg.muted', color: 'text.primary' },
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
  minHeight: 'control',
  paddingInline: '3',
  borderRadius: 'sm',
  color: 'text.primary',
  fontSize: 'sm',
  // Near the right edge the popover shrinks to fit; the one item stays on one line.
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  outline: 'none',
  '&[data-focused]': { bg: 'bg.muted' },
});
