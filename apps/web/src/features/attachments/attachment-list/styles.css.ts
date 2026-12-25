import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  listStyleType: 'none',
});

export const item = css({
  display: 'flex',
  alignItems: 'flex-start',
  // A picture smaller than the mark: the mark stays inside the box, off the next attachment.
  '&[data-masked]': { minWidth: '[5rem]', minHeight: '[2rem]' },
});

export const markedItem = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  alignContent: 'flex-start',
  gap: '2',
  minWidth: '[0]',
  maxWidth: 'full',
});

/** The largest width is here, as a length: a percentage on the image would not count when the frame is sized to it. */
export const imageButton = css({
  display: 'block',
  position: 'relative',
  minWidth: '[0]',
  maxWidth: '[calc(20rem + 2px)]',
  padding: '0',
  bg: 'transparent',
  cursor: 'zoom-in',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
  '&[data-hovered]': { borderColor: 'border.emphasis' },
});

/** The box comes from the stored size (sizeOf in index.tsx): it is there before the picture loads, and stays if its sides differ. */
export const image = css({
  display: 'block',
  maxWidth: 'full',
  maxHeight: '[16rem]',
  width: '[min(var(--image-width) * 1px, 20rem, 16rem * var(--image-ratio))]',
  height: 'auto',
  aspectRatio: '[var(--image-ratio)]',
  objectFit: 'contain',
  bg: 'bg.subtle',
});

export const videoFigure = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  maxWidth: '[min(100%, 32rem)]',
});

export const video = css({
  display: 'block',
  width: '[100%]',
  height: 'auto',
  maxHeight: '[24rem]',
  bg: 'bg.subtle',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
});

export const videoCaption = css({
  fontSize: 'sm',
});

export const videoDownload = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'targetMin',
  touchReach: '1',
  gap: '1',
  color: 'bbs.link',
  '&:visited': { color: 'bbs.linkVisited' },
  '&[data-hovered]': { textDecoration: 'underline' },
});

export const chip = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'targetMin',
  touchReach: '1',
  gap: '2',
  maxWidth: '[min(100%, 24rem)]',
  paddingBlock: '1',
  paddingInline: '2',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.surface',
  color: 'text.primary',
  fontSize: 'sm',
  textDecoration: 'none',
  '&[data-hovered]': { bg: 'bg.hover' },
});

export const kind = css({
  paddingInline: '1',
  bg: 'bg.muted',
  color: 'text.secondary',
  fontSize: 'xs',
  fontWeight: 'semibold',
});

export const name = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const size = css({
  flexShrink: '0',
  color: 'text.muted',
});

/** A chip with a second line: the border and background belong to the box, the link is its first row. */
export const retainedRoot = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  maxWidth: '[min(100%, 24rem)]',
  paddingBlock: '1',
  paddingInline: '2',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.surface',
  color: 'text.primary',
  fontSize: 'sm',
  '&[data-gone]': { borderStyle: 'dashed', borderColor: 'border.subtle', bg: 'bg.canvas', color: 'text.muted' },
});

export const chipRow = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'targetMin',
  touchReach: '1',
  gap: '2',
  minWidth: '[0]',
  color: '[inherit]',
  textDecoration: 'none',
  '&[data-hovered]': { textDecoration: 'underline' },
});

export const note = css({
  fontSize: 'xs',
  color: 'text.secondary',
  '&[data-gone]': { color: 'text.muted' },
});
