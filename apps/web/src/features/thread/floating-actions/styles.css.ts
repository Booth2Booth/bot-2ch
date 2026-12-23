import { css } from '#styled/css';

// The floor of everything that floats at the bottom of a thread is 0.75rem over the safe area; the badge
// (thread-view), the count (reading-progress) and the notice (link-notice) measure from the same floor.

/** Bottom right, in thumb reach: 先頭へ 8 px over 最新へ. */
export const stack = css({
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) + env(safe-area-inset-bottom))]',
  insetInlineEnd: '[calc(token(spacing.3) + env(safe-area-inset-right))]',
  zIndex: 'sticky',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
});

/** Bottom left, level with 最新へ. */
export const back = css({
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) + env(safe-area-inset-bottom))]',
  insetInlineStart: '[calc(token(spacing.3) + env(safe-area-inset-left))]',
  zIndex: 'sticky',
});

/** Over the text of the posts, so it keeps a frame and a fill that the design system's icon button has not: 44 px, with a 16 px icon. */
export const button = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 'tap',
  height: 'tap',
  padding: '0',
  borderRadius: 'none',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.surface',
  color: 'text.secondary',
  boxShadow: 'md',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.hover' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});
