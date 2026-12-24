import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
});

export const heading = css({
  fontSize: 'lg',
  fontWeight: 'semibold',
});

export const list = css({
  listStyleType: 'none',
});

export const row = css({
  paddingBlockEnd: '1',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
});

export const title = css({
  display: 'flex',
  alignItems: 'center',
  minHeight: 'listRow',
  color: 'bbs.link',
  '&:visited': { color: 'bbs.linkVisited' },
});

/** Cut by CSS alone, so a screen reader still gets the whole text. */
export const clipped = css({
  truncate: true,
  minWidth: '[0]',
});

export const detail = css({
  display: 'flex',
  color: 'text.secondary',
  fontSize: 'sm',
  fontVariantNumeric: 'tabular-nums',
});

/** Never cut: only the ask gives way. `pre` keeps the space before the first separator. */
export const facts = css({
  flexShrink: '0',
  whiteSpace: 'pre',
});
