import { css } from '#styled/css';

export const fieldRow = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '0',
  marginBottom: '1',
});

export const fieldLabel = css({
  display: 'flex',
  justifyContent: 'space-between',
  fontSize: 'xs',
  color: 'text.secondary',
  cursor: 'default',
  '&[data-modified]': {
    color: 'accent.base',
  },
});

/** Shared by every text entry. */
export const input = css.raw({
  width: 'full',
  minWidth: 'fieldMinWidth',
  height: 'targetMin',
  paddingBlock: '0',
  paddingInline: '1',
  lineHeight: '[1]',
  bg: 'bg.canvas',
  color: 'text.primary',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  // iOS zooms the page in to a field whose text is under 16px, and does not zoom back.
  fontSize: { base: '[16px]', _finePointer: 'xs' },
  ringInset: 'field',
  '&:read-only': { color: 'text.muted' },
  '&[data-disabled]': { opacity: 0.5, cursor: 'not-allowed' },
});

export const textInput = css(input);

/** Several lines: these keep a line height that text can wrap in. */
export const textArea = css(input, { height: 'auto', minHeight: 'gridButton', paddingBlock: '1', lineHeight: '[1.5]', resize: 'vertical' });

/** The label over an input. A press on it lands in the input, so it covers the gap between them. */
export const inputLabel = css({ alignSelf: 'flex-start', fontSize: 'xs', color: 'text.secondary', touchReach: '1' });
