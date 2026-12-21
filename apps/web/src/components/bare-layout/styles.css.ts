import { css } from '#styled/css';

/** The site layout's page column, without its header controls. */
export const root = css({
  minHeight: 'screenH',
  maxWidth: 'pageMax',
  marginInline: 'auto',
  paddingInline: '3',
  paddingBlockEnd: '8',
  bg: 'bg.canvas',
  color: 'text.primary',
  fontFamily: 'sans',
  fontSize: 'base',
  md: { paddingInline: '5' },
});

export const header = css({
  paddingBlock: '3',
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
