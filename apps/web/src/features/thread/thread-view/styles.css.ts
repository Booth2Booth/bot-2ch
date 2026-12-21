import { css } from '#styled/css';

/** The bottom padding keeps the last post clear of the Latest button in the corner. */
export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  paddingBlockEnd: '[4rem]',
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
 * The title and 公開中, which stays on the title's first line. The top padding centres that line on the 44 px header
 * buttons (components/icon-button) beside it.
 */
export const titleRoot = css({
  // Basis 0, at least its content's min (the title's 12.5rem and 公開中): wider than that, the line breaks.
  flex: '[1 1 0]',
  display: 'flex',
  alignItems: 'flex-start',
  gap: '2',
  paddingBlockStart: '[calc((2.75rem - token(fontSizes.xl) * token(lineHeights.tight)) / 2)]',
});

/** 共有 and the publish buttons: one row that never wraps, at the end of the line (alone on it on a phone). */
export const headerActions = css({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '2',
  marginInlineStart: 'auto',
});

/** A round button fixed in the bottom corner, 44 px (WCAG 2.5.5); the reading count sits to its left. */
export const latest = css({
  position: 'fixed',
  insetBlockEnd: '3',
  insetInlineEnd: '3',
  zIndex: 'sticky',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '[2.75rem]',
  height: '[2.75rem]',
  borderRadius: 'full',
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
  paddingBlock: '1',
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

/** Zero-height and sticky at the bottom: the badge floats over the list without taking space in it. */
export const badgeRoot = css({
  position: 'sticky',
  insetBlockEnd: '4',
  zIndex: 'sticky',
  height: '[0]',
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  overflow: 'visible',
  pointerEvents: 'none',
});
export const badge = css({
  pointerEvents: 'auto',
  paddingBlock: '2',
  paddingInline: '4',
  borderRadius: 'sm',
  bg: 'accent.base',
  color: 'text.onAccent',
  fontWeight: 'semibold',
  boxShadow: 'md',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'accent.solidHover' },
});
