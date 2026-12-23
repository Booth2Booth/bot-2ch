import { iconButton } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

const box = iconButton({ size: 'lg' });

export const popover = css({
  maxWidth: '[min(20rem, calc(100vw - 2rem))]',
  padding: '2',
  borderRadius: 'md',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.elevated',
  color: 'text.primary',
  boxShadow: 'lg',
});

export const dialog = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  outlineStyle: 'none',
  // It takes the focus as it opens, but is no control: the ring would run through its heading.
  '&::after': { content: 'none' },
});

export const heading = css({
  color: 'text.secondary',
  fontSize: 'xs',
  fontWeight: 'semibold',
});

export const root = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1',
});

/** The toggle says what it does beside its bell: it stands alone in the popover. */
export const toggle = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  minHeight: 'control',
  paddingInline: '2',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  bg: 'transparent',
  color: 'text.primary',
  fontSize: 'sm',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.muted' },
  '&[data-selected]': { color: 'accent.base' },
  '&[aria-disabled="true"]': { cursor: 'progress', opacity: '0.7' },
});

export const hint = cx(box, css({ '&&': { cursor: 'help' }, '&[data-warning]': { color: 'danger.base' } }));

export const tooltip = css({
  maxWidth: '[min(16rem, calc(100vw - 2rem))]',
  paddingInline: '2',
  paddingBlock: '1',
  borderRadius: 'sm',
  bg: 'text.primary',
  color: 'bg.canvas',
  fontSize: 'xs',
});

export const steps = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1',
});

export const step = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1',
  color: 'text.secondary',
});

export const srOnly = css({ srOnly: true });
