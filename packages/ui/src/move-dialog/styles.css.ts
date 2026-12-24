import { css } from '#styled/css';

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
  zIndex: 'modal',
});

export const modal = css({
  display: 'flex',
  width: 'full',
  maxWidth: '[28rem]',
  maxHeight: 'full',
  outline: 'none',
});

export const root = css({
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'md',
  boxShadow: 'lg',
  padding: '4',
  outline: 'none',
  flex: '1',
  minWidth: '[0]',
  minHeight: '[0]',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
});

// Two columns, labels and controls, shared by every row through subgrid.
export const form = css({
  display: 'grid',
  gridTemplateColumns: 'fit-content(40%) minmax(0, 1fr)',
  columnGap: '3',
  rowGap: '3',
});

export const title = css({
  gridColumn: '1 / -1',
  fontSize: 'lg',
  fontWeight: 'semibold',
  color: 'text.primary',
  overflowWrap: 'anywhere',
});

const row = {
  display: 'grid',
  gridColumn: '1 / -1',
  gridTemplateColumns: 'subgrid',
} as const;

export const currentRow = css({ ...row, alignItems: 'baseline' });

export const current = css({
  margin: '0',
  fontSize: 'sm',
  color: 'text.primary',
  overflowWrap: 'anywhere',
});

/** RAC marks the Select's root focus-visible while its trigger is: only the trigger shows the ring. */
export const field = css({ ...row, alignItems: 'center', '&[data-focus-visible]::after': { content: 'none' } });

export const reasonField = css({ ...row, alignItems: 'start' });

export const label = css({
  fontSize: 'sm',
  color: 'text.secondary',
  overflowWrap: 'anywhere',
});

/** Level with the first line inside the text area beside it. */
export const reasonLabel = css({
  fontSize: 'sm',
  color: 'text.secondary',
  overflowWrap: 'anywhere',
  paddingBlock: '1',
});

const control = {
  bg: 'bg.canvas',
  color: 'text.primary',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  paddingBlock: '1',
  paddingInline: '2',
  fontSize: 'sm',
  minWidth: '[0]',
} as const;

export const textArea = css({ ...control, resize: 'vertical', '&:read-only': { color: 'text.muted' } });

export const trigger = css({
  ...control,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  minHeight: 'control',
  textAlign: 'left',
  cursor: 'pointer',
  '&[data-hovered]:not([data-pressed])': { bg: 'bg.muted' },
  '&[data-pressed]': { bg: 'bg.subtle' },
  '&[data-focused]': { borderColor: 'accent.base' },
  '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
});

export const value = css({
  minWidth: '[0]',
  overflowWrap: 'anywhere',
  '&[data-placeholder]': { color: 'text.muted' },
});

export const requiredText = css({ srOnly: true });

export const chevron = css({ flexShrink: '0' });

export const popover = css({
  width: 'var(--trigger-width)',
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  borderRadius: 'sm',
  boxShadow: 'lg',
  padding: '1',
  zIndex: 'popover',
  maxHeight: '[200px]',
  overflowY: 'auto',
});

export const listBox = css({
  outline: 'none',
});

export const option = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minHeight: 'control',
  paddingBlock: '1',
  paddingInline: '2',
  fontSize: 'sm',
  color: 'text.secondary',
  borderRadius: 'sm',
  cursor: 'pointer',
  outline: 'none',
  overflowWrap: 'anywhere',
  '&[data-selected]': { color: 'accent.base', fontWeight: 'medium' },
  // A check mark, so the choice does not rest on colour. `::before`: the global focus ring draws on `::after`.
  '&[data-selected]::before': {
    content: '""',
    order: '1',
    flexShrink: '0',
    width: '[0.35rem]',
    height: '[0.65rem]',
    marginInlineStart: 'auto',
    borderStyle: 'solid',
    borderColor: '[currentColor]',
    borderWidth: '[0 2px 2px 0]',
    transform: 'rotate(45deg)',
  },
  '&[data-focused]:not([data-selected])': { bg: 'bg.muted', color: 'text.primary' },
  '&[data-focused][data-selected]': { bg: 'bg.muted', color: 'text.primary' },
});

export const error = css({
  gridColumn: '1 / -1',
  fontSize: 'sm',
  color: 'text.primary',
  bg: 'danger.subtle',
  borderRadius: 'sm',
  paddingBlock: '1',
  paddingInline: '2',
});

export const actions = css({
  gridColumn: '1 / -1',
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

export const submit = css({
  minHeight: 'control',
  paddingInline: '3',
  borderRadius: 'sm',
  borderWidth: '0',
  bg: 'accent.base',
  color: 'text.onAccent',
  fontSize: 'sm',
  fontWeight: 'semibold',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'accent.solidHover' },
  '&[data-disabled]': { bg: 'bg.muted', color: 'text.muted', cursor: 'not-allowed' },
  '&[data-pending]': { bg: 'bg.muted', color: 'text.muted', cursor: 'progress' },
});
