import { css } from '#styled/css';

export const root = css({
  display: 'inline-flex',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
});

export const option = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 'tap',
  minHeight: 'control',
  // The line under the selected one; the same width on top keeps the icon in the middle.
  borderBlockWidth: '3px',
  borderBlockStyle: 'solid',
  borderBlockColor: 'transparent',
  color: 'bbs.link',
  cursor: 'pointer',
  '&:nth-child(n + 2)': { borderInlineStartWidth: '1px', borderInlineStartStyle: 'solid', borderInlineStartColor: 'border.default' },
  '&[data-hovered]:not([data-selected])': { bg: 'bg.hover' },
  '&[data-selected]': { bg: 'accent.base', color: 'text.onAccent', borderBlockEndColor: 'text.onAccent' },
});
