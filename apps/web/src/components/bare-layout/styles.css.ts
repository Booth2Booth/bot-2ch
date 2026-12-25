import { css } from '#styled/css';

/** The site layout's page column, without its header controls. */
export const root = css({
  minHeight: 'screenH',
  maxWidth: 'pageMax',
  marginInline: 'auto',
  paddingInlineStart: '[calc(token(spacing.3) + env(safe-area-inset-left))]',
  paddingInlineEnd: '[calc(token(spacing.3) + env(safe-area-inset-right))]',
  paddingBlockEnd: '[calc(token(spacing.8) + env(safe-area-inset-bottom))]',
  bg: 'bg.canvas',
  color: 'text.primary',
  fontFamily: 'sans',
  fontSize: 'base',
  '--page-gap': 'token(spacing.3)',
  md: {
    paddingInlineStart: '[calc(token(spacing.5) + env(safe-area-inset-left))]',
    paddingInlineEnd: '[calc(token(spacing.5) + env(safe-area-inset-right))]',
  },
});

export const header = css({
  paddingBlockStart: '[calc(token(spacing.3) + env(safe-area-inset-top))]',
  paddingBlockEnd: '3',
  marginBlockEnd: '3',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
});

export const brand = css({
  fontWeight: 'semibold',
  fontSize: 'lg',
  color: 'text.primary',
});
