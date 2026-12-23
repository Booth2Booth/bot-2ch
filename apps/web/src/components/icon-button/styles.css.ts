import { css } from '#styled/css';

/** The same 44 px as Latest; the border and colours of the header's former text buttons. */
export const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: '0',
  width: 'tap',
  height: 'tap',
  padding: '0',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  bg: 'bg.canvas',
  color: 'bbs.link',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.muted' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});
