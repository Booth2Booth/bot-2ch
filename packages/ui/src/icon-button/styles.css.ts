import { cva } from '#styled/css';

// The states a pointer adds are left out where another state sets the same property.
const HOVERED = '&:is([data-hovered], a:hover):not([data-disabled], [data-pending], [data-pressed])';
const PRESSED = '&[data-pressed]:not([data-disabled], [data-pending])';
const HOVERED_UNSELECTED = '&:is([data-hovered], a:hover):not([data-disabled], [data-pending], [data-pressed], [data-selected])';
const PRESSED_UNSELECTED = '&[data-pressed]:not([data-disabled], [data-pending], [data-selected])';

/**
 * The box of a control that shows only an icon. Under a finger the element is the 44 px target, and everything drawn
 * (fill, ring, bar) stays in the box in its middle: `--icon-button-pad` is the invisible part on each side.
 * Fills are backgroundColor: `bg` is the shorthand, which would reset the clip.
 */
export const iconButton = cva({
  base: {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: '0',
    padding: '[var(--icon-button-pad)]',
    backgroundClip: 'content-box',
    backgroundColor: 'transparent',
    color: 'text.secondary',
    borderWidth: '0',
    borderRadius: 'sm',
    cursor: 'pointer',
    transitionProperty: '[color, background-color]',
    transitionDuration: 'fast',
    // The preset's focus ring, 3 px around the drawn box.
    '&::after': { inset: '[calc(var(--icon-button-pad) - 3px)]' },
    '&[data-pending]': { color: 'text.muted', cursor: 'progress' },
    '&[data-disabled]': { opacity: '0.5', cursor: 'not-allowed' },
    // The open page, in the way of a selected tab: a bar, so that it does not rest on colour.
    '&[aria-current="page"]': { color: 'text.primary' },
    '&[aria-current="page"]::before': {
      content: '""',
      position: 'absolute',
      insetInline: '[var(--icon-button-pad)]',
      insetBlockEnd: '[var(--icon-button-pad)]',
      height: '[2px]',
      backgroundColor: 'accent.base',
    },
  },
  variants: {
    size: {
      sm: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 24px) / 2)', _finePointer: '0px' }, boxSize: { base: 'tap', _finePointer: 'targetMin' } },
      md: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 24px) / 2)', _finePointer: '0px' }, boxSize: { base: 'tap', _finePointer: 'targetMin' } },
      lg: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 28px) / 2)', _finePointer: '0px' }, boxSize: { base: 'tap', _finePointer: '[28px]' } },
    },
    /** How a toggle shows that it is on: in colour (its icon changes shape too), or as the filled segment of a switch. */
    selected: {
      tint: {
        [HOVERED]: { backgroundColor: 'bg.muted', color: 'text.primary' },
        [PRESSED]: { backgroundColor: 'bg.hover', color: 'text.primary' },
        '&[data-selected]': { color: 'accent.base' },
      },
      fill: {
        [HOVERED_UNSELECTED]: { backgroundColor: 'bg.muted', color: 'text.primary' },
        [PRESSED_UNSELECTED]: { backgroundColor: 'bg.hover', color: 'text.primary' },
        '&[data-selected]': { backgroundColor: 'accent.base', color: 'text.onAccent' },
        '&[data-selected]::before': {
          content: '""',
          position: 'absolute',
          insetInline: '[calc(var(--icon-button-pad) + 7px)]',
          insetBlockEnd: '[calc(var(--icon-button-pad) + 2px)]',
          height: '[2px]',
          backgroundColor: '[currentColor]',
        },
      },
    },
  },
  defaultVariants: { size: 'md', selected: 'tint' },
});

/**
 * Icon buttons side by side: 4 px apart under a mouse, their targets touching under a finger. `edge` pulls the row out
 * by the invisible part of its first or last target, so that the drawn box sits on the edge of the column.
 */
export const iconButtonRow = cva({
  base: { display: 'flex', flexShrink: '0', gap: { base: '0', _finePointer: '1' } },
  variants: {
    size: {
      md: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 24px) / 2)', _finePointer: '0px' } },
      lg: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 28px) / 2)', _finePointer: '0px' } },
    },
    edge: {
      none: {},
      start: { marginInlineStart: '[calc(var(--icon-button-pad) * -1)]' },
      end: { marginInlineEnd: '[calc(var(--icon-button-pad) * -1)]' },
    },
  },
  defaultVariants: { size: 'md', edge: 'none' },
});
