import { iconButton } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

// The floor of everything that floats at the bottom of a thread is 0.75rem over the safe area; the badge
// (thread-view), the count (reading-progress) and the notice (link-notice) measure from the same floor.

/** The invisible part of a target on each side of its frame: the distances here are between frames. */
const PAD = { base: 'calc((var(--sizes-tap) - var(--sizes-floating-button)) / 2)', _finePointer: '0px' };

/** Bottom right, in thumb reach: 先頭へ over 最新へ, as far from each other as from the edges. */
export const stack = css({
  '--floating-pad': PAD,
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) - var(--floating-pad) + env(safe-area-inset-bottom))]',
  insetInlineEnd: '[calc(token(spacing.3) - var(--floating-pad) + env(safe-area-inset-right))]',
  zIndex: 'sticky',
  display: 'flex',
  flexDirection: 'column',
  gap: '[calc(token(spacing.3) - var(--floating-pad) * 2)]',
});

/** Bottom left, level with 最新へ. */
export const back = css({
  '--floating-pad': PAD,
  position: 'fixed',
  insetBlockEnd: '[calc(token(spacing.3) - var(--floating-pad) + env(safe-area-inset-bottom))]',
  insetInlineStart: '[calc(token(spacing.3) - var(--floating-pad) + env(safe-area-inset-left))]',
  zIndex: 'sticky',
});

/** The header's icon button, over the text of the posts: so it has a frame and a fill, behind the icon and inside the target. */
export const button = cx(
  iconButton({ size: 'floating' }),
  css({
    isolation: 'isolate',
    '&::before': {
      content: '""',
      position: 'absolute',
      inset: '[var(--icon-button-pad)]',
      zIndex: '[-1]',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: 'border.default',
      bg: 'bg.surface',
      boxShadow: 'md',
    },
    '&[data-hovered]::before': { bg: 'bg.hover' },
  }),
);
