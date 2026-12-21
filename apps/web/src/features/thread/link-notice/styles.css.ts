import { css } from '#styled/css';

/** Fixed above the new-posts badge (bottom centre) and clear of Latest (bottom corner); takes no clicks. */
export const root = css({
  position: 'fixed',
  insetBlockEnd: '[5rem]',
  insetInline: '0',
  zIndex: 'toast',
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
});

export const bubble = css({
  paddingBlock: '2',
  paddingInline: '4',
  borderRadius: 'full',
  bg: 'bg.elevated',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  color: 'text.primary',
  fontSize: 'sm',
  boxShadow: 'md',
});
