import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

/** The bottom padding keeps the last post clear of the buttons stacked in the corner (floating-actions). */
export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  paddingBlockEnd: '[calc(7.5rem + env(safe-area-inset-bottom))]',
});

export const header = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
});

/** The title keeps 12.5rem at least: where the buttons do not fit beside it, their row moves under the title. */
export const headerRow = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  columnGap: '3',
  rowGap: '2',
});

/**
 * The title and 公開中, which stays on the title's first line. Under a finger the top padding centres that line on
 * the 44 px targets beside it; under a mouse the line is the taller of the two, and headerActions is centred on it.
 */
export const titleRoot = css({
  // Basis 0, at least its content's min (the title's 12.5rem and 公開中): wider than that, the line breaks.
  flex: '[1 1 0]',
  display: 'flex',
  alignItems: 'flex-start',
  gap: '2',
  paddingBlockStart: { base: '[calc((token(sizes.tap) - token(fontSizes.xl) * token(lineHeights.tight)) / 2)]', _finePointer: '0' },
});

/** 共有 and the ⋯ menu: one row that never wraps, at the end of the line (alone on it on a phone). */
export const headerActions = cx(
  iconButtonRow({ size: 'lg', edge: 'end' }),
  css({ marginInlineStart: 'auto', paddingBlockStart: { base: '0', _finePointer: '[calc((token(fontSizes.xl) * token(lineHeights.tight) - token(sizes.gridButton)) / 2)]' } }),
);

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
  minWidth: '[12.5rem]',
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

export const gapButton = css({
  minHeight: 'control',
  paddingInline: '4',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.canvas',
  color: 'bbs.link',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.hover' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});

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
