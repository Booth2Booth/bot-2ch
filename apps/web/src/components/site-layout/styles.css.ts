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

/** What the header takes at the top of the screen, and the room under it, for what stays right below it (the thread's bar). */
export const headed = css({
  '--page-top': 'calc(token(spacing.1) * 2 + token(sizes.tap) + 1px + env(safe-area-inset-top))',
  '--page-gap': 'token(spacing.3)',
  // The header's line is as wide as the column: what is under it may cover the page beside its ends.
  '--page-line': '-1px',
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
  paddingBlockStart: '[calc(token(spacing.1) + env(safe-area-inset-top))]',
  paddingBlockEnd: '1',
  marginBlockEnd: '3',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
  // As wide as the posts of a thread that pass under it; its line stays as wide as the column.
  _after: { content: '""', position: 'absolute', insetInline: '-3', insetBlock: '0', zIndex: '[-1]', bg: 'bg.canvas' },
});

export const brand = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'tap',
  fontWeight: 'semibold',
  fontSize: 'lg',
  color: 'text.primary',
  textDecoration: 'none',
});

/** Something to see in the menu: a dot on the corner of its button, ringed in the header's background. Drawn as a border, which forced colours keep. */
export const dot = css({
  position: 'absolute',
  insetBlockStart: '[calc(var(--icon-button-pad) + 4px)]',
  insetInlineEnd: '[calc(var(--icon-button-pad) + 4px)]',
  borderWidth: '[3px]',
  borderStyle: 'solid',
  borderColor: 'danger.base',
  borderRadius: 'full',
  boxShadow: '[0 0 0 1px var(--colors-bg-canvas)]',
});
