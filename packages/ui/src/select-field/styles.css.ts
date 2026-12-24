import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '0',
});

export const triggerStyle = css.raw({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  width: 'full',
  minWidth: 'fieldMinWidth',
  minHeight: 'targetMin',
  paddingInline: '1',
  lineHeight: '[1]',
  textAlign: 'start',
  touchReach: '1',
  bg: 'bg.canvas',
  color: 'text.primary',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  fontSize: 'xs',
  cursor: 'pointer',
  '&[data-hovered]:not([data-pressed])': { bg: 'bg.muted', borderColor: 'border.emphasis' },
  '&[data-pressed]': { bg: 'bg.subtle' },
});

export const trigger = css(triggerStyle);

/** A long name wraps, and the trigger grows with it. */
export const value = css({
  minWidth: '[0]',
  paddingBlock: '[2px]',
  // One line of the larger text of a phone still fits the 24px box.
  lineHeight: { base: '[1.4]', _finePointer: '[1.5]' },
  overflowWrap: 'anywhere',
  '&[data-placeholder]': { color: 'text.muted' },
});

export const arrow = css({ flexShrink: '0' });

export const popoverStyle = css.raw({
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
  borderRadius: 'sm',
  padding: '1',
  minWidth: '[var(--trigger-width)]',
  zIndex: 'popover',
  maxHeight: 'popoverMaxHeight',
  overflowY: 'auto',
});

export const popover = css(popoverStyle);

export const listBox = css({
  outline: 'none',
});

export const option = css({
  display: 'flex',
  alignItems: 'center',
  minHeight: 'targetMin',
  paddingInline: '2',
  lineHeight: '[1.2]',
  overflowWrap: 'anywhere',
  fontSize: 'xs',
  color: 'text.secondary',
  borderRadius: 'sm',
  cursor: 'pointer',
  outline: 'none',
  '&[data-focused]:not([data-selected])': { bg: 'bg.muted', color: 'text.primary' },
  '&[data-selected]': { color: 'accent.base', fontWeight: 'semibold' },
  '&[data-hovered]:not([data-selected])': { bg: 'bg.muted', color: 'text.primary' },
});
