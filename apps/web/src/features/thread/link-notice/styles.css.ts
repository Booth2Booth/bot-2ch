import { css } from '#styled/css';

/** Fixed above the new-posts badge, which is `tap` high and level with 先頭へ, and so above the buttons in the corner; takes no clicks. */
export const root = css({
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) * 2 + token(sizes.floatingButton) + token(sizes.tap) + token(spacing.2) + env(safe-area-inset-bottom))]',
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
