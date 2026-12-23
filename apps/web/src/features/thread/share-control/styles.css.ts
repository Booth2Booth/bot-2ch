import { css } from '#styled/css';

/** The publish buttons beside 共有, and a failed publish said under them. */
export const root = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-end',
  gap: '2',
});

/** One line box of the title (fontSize xl, lineHeight tight): the chip is centred in it, on the title's first line. */
export const badgeRoot = css({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: '0',
  height: '[calc(token(fontSizes.xl) * token(lineHeights.tight))]',
});

/** A globe and 公開中: the state colour with its own text colour (text.onState is AA on state.on). */
export const badge = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  paddingBlock: '1',
  paddingInline: '2',
  borderRadius: 'sm',
  bg: 'state.on',
  color: 'text.onState',
  fontSize: 'xs',
  fontWeight: 'semibold',
  lineHeight: 'tight',
  whiteSpace: 'nowrap',
});

export const error = css({
  textAlign: 'end',
  // The row reaches past the column by the invisible part of its last target; text ends at the column.
  paddingInlineEnd: '[var(--icon-button-pad)]',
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
  bg: 'bg.scrim',
  // Above Latest and the link notice; the same layer as the board delete dialog.
  zIndex: 'modal',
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
  minHeight: 'control',
  paddingInline: '3',
  borderRadius: 'sm',
  borderWidth: '0',
  bg: 'transparent',
  color: 'text.secondary',
  fontSize: 'sm',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.muted', color: 'text.primary' },
  '&[data-disabled]': { cursor: 'not-allowed', color: 'text.muted' },
});

export const confirm = css({
  minHeight: 'control',
  paddingInline: '3',
  borderRadius: 'sm',
  borderWidth: '0',
  bg: 'danger.solid',
  color: 'text.onDanger',
  fontSize: 'sm',
  fontWeight: 'semibold',
  cursor: 'pointer',
  '&[data-pending]': { cursor: 'progress' },
});
