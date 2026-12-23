import { css } from '#styled/css';

export const popover = css({
  display: 'flex',
  bg: 'bg.elevated',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'md',
  boxShadow: 'lg',
});

export const menu = css({
  minWidth: '[120px]',
  padding: '1',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  outlineStyle: 'none',
});

export const item = css({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minHeight: 'summary',
  paddingInlineStart: { base: '3', _finePointer: '2' },
  paddingInlineEnd: '3',
  borderRadius: 'sm',
  color: 'text.primary',
  fontSize: { base: 'sm', _finePointer: 'xs' },
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  // `outline: 'none'` is a transparent outline, which forced colours would paint on every row.
  outlineStyle: 'none',
  outlineWidth: '2px',
  outlineColor: 'transparent',
  outlineOffset: '[-2px]',
  '&[data-focused]': { bg: 'bg.muted', outlineStyle: 'solid' },
  '&[data-disabled]': { color: 'text.muted', cursor: 'default' },
  '&[aria-current="page"]': { fontWeight: 'semibold' },
  // A border, which forced colours keep: the mark does not rest on colour.
  '&[aria-current="page"]::before': {
    content: '""',
    position: 'absolute',
    insetBlock: '1',
    insetInlineStart: '0',
    borderInlineStartWidth: '2px',
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: 'accent.base',
  },
});

export const icon = css({ display: 'inline-flex', flexShrink: '0', color: 'text.secondary' });

export const separator = css({
  marginBlock: '1',
  borderWidth: '0',
  borderBlockStartWidth: '1px',
  borderBlockStartStyle: 'solid',
  borderBlockStartColor: 'border.default',
});
