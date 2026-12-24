import { cva } from '#styled/css';

export const button = cva({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1',
    minHeight: 'targetMin',
    paddingInline: '2',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderRadius: 'sm',
    fontSize: 'xs',
    lineHeight: '[1]',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    touchReach: '2',
    '&[data-disabled]': { cursor: 'not-allowed' },
    '&[data-pending]': { cursor: 'progress' },
  },
  variants: {
    variant: {
      primary: {
        bg: 'accent.base',
        color: 'text.onAccent',
        '&[data-hovered]:not([data-disabled], [data-pending])': { bg: 'accent.solidHover' },
        '&:is([data-disabled], [data-pending])': { bg: 'bg.muted', color: 'text.muted' },
      },
      secondary: {
        bg: 'bg.surface',
        color: 'text.primary',
        borderColor: 'border.default',
        '&[data-hovered]:not([data-disabled], [data-pending])': { bg: 'bg.muted', borderColor: 'border.emphasis' },
        '&:is([data-disabled], [data-pending])': { color: 'text.muted' },
      },
      /** Leads on to more of the page: a secondary button in the colour of a link. */
      link: {
        bg: 'bg.surface',
        color: 'bbs.link',
        borderColor: 'border.default',
        '&[data-hovered]:not([data-disabled], [data-pending])': { bg: 'bg.muted', borderColor: 'border.emphasis' },
        '&:is([data-disabled], [data-pending])': { color: 'text.muted' },
      },
      ghost: {
        bg: 'transparent',
        color: 'text.secondary',
        '&[data-hovered]:not([data-disabled], [data-pending])': { bg: 'bg.muted', color: 'text.primary' },
        '&:is([data-disabled], [data-pending])': { color: 'text.muted' },
      },
      danger: {
        bg: 'danger.solid',
        color: 'text.onDanger',
        '&[data-hovered]:not([data-disabled], [data-pending])': { borderColor: 'danger.base' },
        '&:is([data-disabled], [data-pending])': { bg: 'bg.muted', color: 'text.muted' },
      },
    },
  },
  defaultVariants: { variant: 'secondary' },
});
