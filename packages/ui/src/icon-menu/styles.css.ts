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

/** Under a finger the rows reach the menu's edges and each other: 36 px each, with no dead strip beside them. */
export const menu = css({
  minWidth: 'menuMinWidth',
  paddingInline: { base: '0', _finePointer: '1' },
  paddingBlock: { base: '[2px]', _finePointer: '1' },
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  outlineStyle: 'none',
});

export const item = css({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minHeight: { base: '[36px]', _finePointer: 'targetMin' },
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
  // The keyboard's ring stays inside a row that ends where the menu does.
  '&::after': { inset: { base: '0', _finePointer: '[-3px]' } },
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
  marginBlock: '0',
  borderWidth: '0',
  borderBlockStartWidth: '1px',
  borderBlockStartStyle: 'solid',
  borderBlockStartColor: 'border.default',
});
