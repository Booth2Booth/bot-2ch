import { css } from '#styled/css';

/** The same 44 px as Latest; the border and colours of the header's former text buttons. */
export const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: '0',
  width: '[2.75rem]',
  height: '[2.75rem]',
  padding: '0',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  bg: 'bg.canvas',
  color: 'bbs.link',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.muted' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});

/** The look of the notification hints' tooltip (notify-toggle). */
export const tooltip = css({
  maxWidth: '[min(16rem, calc(100vw - 2rem))]',
  paddingInline: '2',
  paddingBlock: '1',
  borderRadius: 'sm',
  bg: 'text.primary',
  color: 'bg.canvas',
  fontSize: 'xs',
});
