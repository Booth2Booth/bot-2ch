import { css } from '#styled/css';

const iconButton = css.raw({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '[1.75rem]',
  height: '[1.75rem]',
  padding: '0',
  borderRadius: 'md',
  bg: 'transparent',
  color: 'text.secondary',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.hover' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[1px]' },
});

export const bell = css(iconButton, {
  // 24px keeps the header's 27px line box (WCAG 2.5.8 asks for 24); the ring below widens the press target to
  // 28px, growing inward from the header's end so it never sticks out of it.
  width: '[1.5rem]',
  height: '[1.5rem]',
  '&::before': { content: '""', position: 'absolute', insetBlock: '[-2px]', insetInlineStart: '[-4px]', insetInlineEnd: '0' },
  '&[data-look="on"]': { color: 'bbs.link' },
});

/** The bell's "something to see" mark: a dot on its corner, ringed in the header's background. */
export const dot = css({
  display: 'none',
  position: 'absolute',
  insetBlockStart: '1',
  insetInlineEnd: '1',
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
