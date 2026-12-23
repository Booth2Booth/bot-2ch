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
  position: 'relative',
  color: 'bbs.link',
  cursor: 'pointer',
  '&:nth-child(n + 2)': { borderInlineStartWidth: '1px', borderInlineStartStyle: 'solid', borderInlineStartColor: 'border.default' },
  '&[data-hovered]:not([data-selected])': { bg: 'bg.hover' },
  '&[data-selected]': { bg: 'accent.base', color: 'text.onAccent' },
  // A mark that is not a colour; ::after is the focus ring.
  '&[data-selected]::before': {
    content: '""',
    position: 'absolute',
    insetBlockEnd: '1',
    insetInline: '3',
    height: '[2px]',
    bg: '[currentColor]',
  },
});
