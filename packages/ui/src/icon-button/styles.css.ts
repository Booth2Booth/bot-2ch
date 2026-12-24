import { cva } from '#styled/css';

// The states a pointer adds are left out where another state sets the same property.
const HOVERED = '&[data-hovered]:not([data-disabled], [aria-disabled="true"], [data-pending], [data-pressed])';
const PRESSED = '&[data-pressed]:not([data-disabled], [aria-disabled="true"], [data-pending])';
const HOVERED_UNSELECTED = '&[data-hovered]:not([data-disabled], [data-pending], [data-pressed], [data-selected])';
const PRESSED_UNSELECTED = '&[data-pressed]:not([data-disabled], [data-pending], [data-selected])';

// The boxes are those of naporin0624/ui. Its icons (14 px, 12 px in a dense row) were too small here: they are 2 px larger, and 2 px more under a finger.
const DENSE_ICON = { base: '16px', _finePointer: '14px' };
const TOOLBAR_ICON = { base: '18px', _finePointer: '16px' };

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
  },
  variants: {
    size: {
      sm: { '--icon-size': DENSE_ICON, '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 24px) / 2)', _finePointer: '0px' }, boxSize: { base: 'tap', _finePointer: 'targetMin' } },
      md: { '--icon-size': DENSE_ICON, '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 24px) / 2)', _finePointer: '0px' }, boxSize: { base: 'tap', _finePointer: 'targetMin' } },
      lg: {
        '--icon-size': TOOLBAR_ICON,
        '--icon-button-pad': { base: 'calc((var(--sizes-tap) - var(--sizes-grid-button)) / 2)', _finePointer: '0px' },
        boxSize: { base: 'tap', _finePointer: 'gridButton' },
      },
      /** Over the page: the caller draws a frame, `--icon-button-pad` inside the target. */
      floating: {
        '--icon-size': TOOLBAR_ICON,
        '--icon-button-pad': { base: 'calc((var(--sizes-tap) - var(--sizes-floating-button)) / 2)', _finePointer: '0px' },
        boxSize: { base: 'tap', _finePointer: 'floatingButton' },
      },
    },
    variant: {
      ghost: {},
      /** A line around the drawn box, not around the target. */
      outline: {
        '&::before': {
          content: '""',
          position: 'absolute',
          inset: '[var(--icon-button-pad)]',
          borderWidth: '1px',
          borderStyle: 'solid',
          borderColor: 'border.default',
          pointerEvents: 'none',
        },
        '&[data-hovered]:not([aria-disabled="true"])::before': { borderColor: 'border.emphasis' },
        '&[aria-disabled="true"]': { opacity: '0.5', cursor: 'not-allowed' },
      },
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
          insetInline: '[calc((100% - var(--icon-size)) / 2)]',
          insetBlockEnd: '[calc(var(--icon-button-pad) + 2px)]',
          // A border, which forced colours keep where they drop the fill.
          borderBlockEndWidth: '2px',
          borderBlockEndStyle: 'solid',
          borderBlockEndColor: '[currentColor]',
        },
      },
    },
  },
  defaultVariants: { size: 'md', selected: 'tint', variant: 'ghost' },
});

/**
 * Icon buttons side by side: spacing.1 apart under a mouse, their targets touching under a finger. `edge` pulls the row out
 * by the invisible part of its first or last target, so that the drawn box sits on the edge of the column.
 */
export const iconButtonRow = cva({
  base: { display: 'flex', flexShrink: '0', gap: { base: '0', _finePointer: '1' } },
  variants: {
    size: {
      md: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - 24px) / 2)', _finePointer: '0px' } },
      lg: { '--icon-button-pad': { base: 'calc((var(--sizes-tap) - var(--sizes-grid-button)) / 2)', _finePointer: '0px' } },
    },
    edge: {
      none: {},
      start: { marginInlineStart: '[calc(var(--icon-button-pad) * -1)]' },
      end: { marginInlineEnd: '[calc(var(--icon-button-pad) * -1)]' },
    },
  },
  defaultVariants: { size: 'md', edge: 'none' },
});
