import { css } from '#styled/css';

const iconButton = css.raw({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 'tap',
  height: 'tap',
  padding: '0',
  borderRadius: 'md',
  bg: 'transparent',
  color: 'text.secondary',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.hover' },
});

/** The same 44 px as the header's other icons. */
export const bell = css(iconButton, {
  '&[data-look="on"]': { color: 'bbs.link' },
});

/** The bell's box without the bell's behaviour. */
export const slot = css(iconButton, { cursor: 'default' });

/** The bell's "something to see" mark: a dot on its corner, ringed in the header's background. */
export const dot = css({
  display: 'none',
  position: 'absolute',
  insetBlockStart: '3',
  insetInlineEnd: '3',
  width: '[0.5rem]',
  height: '[0.5rem]',
  borderRadius: 'full',
  bg: 'danger.base',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'bg.canvas',
  '&[data-attention]': { display: 'block' },
});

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
  outline: 'none',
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

export const toggle = css(iconButton, {
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  '&[data-selected]': { borderColor: 'bbs.link', color: 'bbs.link' },
  '&[aria-disabled="true"]': { cursor: 'progress', opacity: '0.7' },
});

export const hint = css(iconButton, {
  cursor: 'help',
  '&[data-warning]': { color: 'danger.base' },
});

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
