import { css } from '#styled/css';

/** Fixed above the new-posts badge and the buttons stacked in the corner (two of `tap`); takes no clicks. */
export const root = css({
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) + token(sizes.tap) * 2 + token(spacing.2) * 2 + env(safe-area-inset-bottom))]',
  insetInline: '3',
  zIndex: 'toast',
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
});

export const bubble = css({
  paddingBlock: '2',
  paddingInline: '4',
  borderRadius: 'sm',
  bg: 'bg.elevated',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  color: 'text.primary',
  fontSize: 'sm',
  boxShadow: 'md',
});
