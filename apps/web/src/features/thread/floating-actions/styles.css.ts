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

/** A square, 44 px (WCAG 2.5.5) button that shows only its icon. */
export const button = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '[2.75rem]',
  height: '[2.75rem]',
  padding: '0',
  borderRadius: 'none',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.surface',
  color: 'bbs.link',
  boxShadow: 'md',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.hover' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});
