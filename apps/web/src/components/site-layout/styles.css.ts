import { css } from '#styled/css';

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
  md: {
    paddingInlineStart: '[calc(token(spacing.5) + env(safe-area-inset-left))]',
    paddingInlineEnd: '[calc(token(spacing.5) + env(safe-area-inset-right))]',
  },
});

/** Sticky in the page column: it stays at the top while the page scrolls, over the posts it passes. */
export const header = css({
  position: 'sticky',
  insetBlockStart: '0',
  zIndex: 'sticky',
  bg: 'bg.canvas',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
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
  textDecoration: 'none',
});

/** An icon the size of the bell beside it; the route that is open shows in the link color, the others muted. */
export const navLink = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '[1.75rem]',
  height: '[1.75rem]',
  borderRadius: 'md',
  color: 'text.secondary',
  outline: 'none',
  '&:hover': { bg: 'bg.hover' },
  '&:focus-visible': { outline: '[2px solid var(--colors-accent-base)]', outlineOffset: '[1px]' },
  '&[data-status="active"]': { color: 'bbs.link' },
});

export const nav = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
});
