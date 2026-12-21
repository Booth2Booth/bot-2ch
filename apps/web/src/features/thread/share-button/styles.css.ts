import { css } from '#styled/css';

export const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  flexShrink: '0',
  minHeight: '[2.5rem]',
  paddingInline: '3',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'full',
  bg: 'bg.canvas',
  color: 'bbs.link',
  fontSize: 'sm',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.muted' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
});
