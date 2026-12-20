import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  fontSize: 'sm',
});

export const toggle = css({
  paddingInline: '2',
  paddingBlock: '1',
  borderRadius: 'md',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
  bg: 'transparent',
  color: 'text.secondary',
  fontSize: 'sm',
  cursor: 'pointer',
  '&[data-selected]': { borderColor: 'bbs.link', color: 'bbs.link' },
  '&[data-disabled]': { cursor: 'progress', opacity: '0.7' },
});

export const note = css({
  color: 'text.secondary',
  fontSize: 'xs',
});
