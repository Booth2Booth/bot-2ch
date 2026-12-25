import { button } from '@bot-2ch/ui/button';
import { css } from '#styled/css';

/** The bottom padding keeps the last post clear of the buttons stacked in the corner (floating-actions). */
export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  paddingBlockEnd: '[calc(7.5rem + env(safe-area-inset-bottom))]',
});

/** Right under the bar, whose line is high enough to keep the two apart. */
export const header = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  marginBlockStart: '-3',
});

/** Empty until a read fails; an <output> (a polite status region). */
export const headerStatus = css({
  color: 'text.secondary',
  fontSize: 'sm',
  '&:empty': { display: 'none' },
});

export const title = css({
  fontSize: 'xl',
  lineHeight: 'tight',
  fontWeight: 'semibold',
  color: 'text.primary',
  wordBreak: '[auto-phrase]',
  overflowWrap: 'anywhere',
});

export const notice = css({
  paddingBlock: '2',
  paddingInline: '3',
  bg: 'bg.surface',
  color: 'text.secondary',
  fontSize: 'sm',
});

export const posts = css({
  display: 'flex',
  flexDirection: 'column',
  listStyleType: 'none',
});

export const post = css({
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
});

export const end = css({
  height: '[1px]',
});

/** A run of posts not loaded: where they would be, with the reads that fill it from either side. */
export const gap = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '2',
  paddingBlock: '4',
  paddingInline: '3',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'dashed',
  borderBlockEndColor: 'border.default',
  bg: 'bg.surface',
});

export const gapTop = css({
  alignSelf: 'stretch',
  height: '[1px]',
});

export const gapText = css({
  color: 'text.secondary',
  fontSize: 'sm',
  textAlign: 'center',
});

export const gapActions = css({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: '2',
});

export const gapButton = button({ variant: 'link' });

export const gapStatus = css({
  color: 'text.secondary',
  fontSize: 'sm',
  '&:empty': { display: 'none' },
});

/** Zero-height and sticky at the bottom, level with 先頭へ: the row under it holds the count, too wide to share on a phone. */
export const badgeRoot = css({
  '--badge-pad': { base: 'calc((var(--sizes-tap) - var(--sizes-floating-button)) / 2)', _finePointer: '0px' },
  position: 'sticky',
  insetBlockEnd: '[calc(token(spacing.3) * 2 + token(sizes.floatingButton) - var(--badge-pad) + env(safe-area-inset-bottom))]',
  zIndex: 'sticky',
  height: '[0]',
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  overflow: 'visible',
  pointerEvents: 'none',
});

/** Drawn as high as the floating buttons; under a finger `--badge-pad` is the invisible part of the target over and under it. */
export const badge = css({
  position: 'relative',
  isolation: 'isolate',
  pointerEvents: 'auto',
  height: { base: 'tap', _finePointer: 'floatingButton' },
  paddingInline: '3',
  color: 'text.onAccent',
  fontSize: 'sm',
  fontWeight: 'semibold',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  '&::before': {
    content: '""',
    position: 'absolute',
    insetInline: '0',
    insetBlock: '[var(--badge-pad)]',
    zIndex: '[-1]',
    bg: 'accent.base',
    boxShadow: 'md',
  },
  '&[data-hovered]::before': { bg: 'accent.solidHover' },
  // The preset's focus ring, 3 px around the drawn box.
  '&::after': { insetBlock: '[calc(var(--badge-pad) - 3px)]' },
});
