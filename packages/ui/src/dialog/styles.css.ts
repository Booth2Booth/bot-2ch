import { css } from '#styled/css';

export const overlay = css({
  position: 'fixed',
  top: '0',
  left: '0',
  width: 'screenW',
  height: 'screenH',
  bg: 'bg.scrim',
  zIndex: 'modal',
});

export const root = css({
  position: 'fixed',
  top: '[50%]',
  left: '[50%]',
  transform: '[translate(-50%, -50%)]',
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
  borderRadius: 'sm',
  padding: '3',
  zIndex: 'modalContent',
  width: 'dialogWidth',
  maxWidth: '[calc(100% - token(spacing.4) * 2)]',
  boxShadow: 'lg',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
});

export const title = css({
  fontSize: 'sm',
  fontWeight: 'semibold',
  color: 'text.primary',
  overflowWrap: 'anywhere',
});

export const actions = css({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '1',
});

// The frame of a react-aria ModalOverlay > Modal > Dialog, which the dialogs with a form share.

/** RAC sets --visual-viewport-height on the overlay: the height left above a phone's software keyboard. */
export const modalOverlay = css({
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
  zIndex: 'modal',
});

export const modal = css({
  display: 'flex',
  width: 'full',
  maxWidth: 'dialogWidth',
  maxHeight: 'full',
  outline: 'none',
});

export const modalDialog = css({
  flex: '1',
  minWidth: '[0]',
  minHeight: '[0]',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  padding: '3',
  bg: 'bg.surface',
  color: 'text.primary',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  boxShadow: 'lg',
  outline: 'none',
});

/** The parts of a dialog under each other. */
export const stack = css({ display: 'flex', flexDirection: 'column', gap: '2' });

/** A label over its control. */
export const field = css({ display: 'flex', flexDirection: 'column', gap: '1' });

export const description = css({ fontSize: 'xs', color: 'text.secondary' });

export const error = css({
  paddingBlock: '1',
  paddingInline: '2',
  borderRadius: 'sm',
  bg: 'danger.subtle',
  color: 'text.primary',
  fontSize: 'xs',
});
