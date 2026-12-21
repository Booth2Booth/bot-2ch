import { css } from '#styled/css';

/** The publish buttons beside 共有: they wrap under each other on a narrow screen. */
export const root = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '2',
});

/** Same shape as 共有 (share-button): square corners, 2.5rem high. */
export const button = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  flexShrink: '0',
  minHeight: '[2.5rem]',
  paddingInline: '3',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  bg: 'bg.canvas',
  color: 'bbs.link',
  fontSize: 'sm',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.muted' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});

/** ■公開中: the state colour with its own text colour (text.onState is AA on state.on). */
export const badge = css({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: '0',
  paddingBlock: '1',
  paddingInline: '2',
  borderRadius: 'sm',
  bg: 'state.on',
  color: 'text.onState',
  fontSize: 'xs',
  fontWeight: 'semibold',
  whiteSpace: 'nowrap',
});

export const error = css({
  flexBasis: 'full',
  textAlign: 'end',
  fontSize: 'sm',
  color: 'text.primary',
});

/** RAC sets --visual-viewport-height on the overlay: the height left above a phone's software keyboard. */
export const overlay = css({
  position: 'fixed',
  top: '0',
  left: '0',
  width: 'full',
  height: '[var(--visual-viewport-height, 100dvh)]',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '4',
  bg: '[color-mix(in oklch, var(--colors-bg-subtle) 70%, transparent)]',
  // Above Latest and the link notice; the same layer as the board delete dialog (the preset has no zIndex tokens).
  zIndex: '[200]',
});

export const modal = css({
  display: 'flex',
  width: 'full',
  maxWidth: '[28rem]',
  maxHeight: 'full',
  outline: 'none',
});

/** A decision dialog: one block, read and choose (ui-ux.md). */
export const dialog = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  flex: '1',
  padding: '4',
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'md',
  boxShadow: 'lg',
  outline: 'none',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
});

export const dialogTitle = css({
  fontSize: 'lg',
  fontWeight: 'semibold',
  color: 'text.primary',
});

export const description = css({
  fontSize: 'sm',
  color: 'text.secondary',
});

export const dialogError = css({
  paddingBlock: '1',
  paddingInline: '2',
  borderRadius: 'sm',
  bg: 'danger.subtle',
  color: 'text.primary',
  fontSize: 'sm',
});

export const dialogActions = css({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '2',
});

export const cancel = css({
  paddingBlock: '1',
  paddingInline: '3',
  borderRadius: 'sm',
  borderWidth: '0',
  bg: 'transparent',
  color: 'text.secondary',
  fontSize: 'sm',
  cursor: 'pointer',
  outline: 'none',
  '&[data-hovered]': { bg: 'bg.muted', color: 'text.primary' },
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
  '&[data-disabled]': { cursor: 'not-allowed', color: 'text.muted' },
});

export const confirm = css({
  paddingBlock: '1',
  paddingInline: '3',
  borderRadius: 'sm',
  borderWidth: '0',
  bg: 'danger.solid',
  color: 'text.onDanger',
  fontSize: 'sm',
  fontWeight: 'semibold',
  cursor: 'pointer',
  outline: 'none',
  '&[data-focus-visible]': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[2px]' },
  '&[data-pending]': { cursor: 'progress' },
});
