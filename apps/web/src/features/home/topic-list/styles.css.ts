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
  // The focus ring reaches 3px outside the link: without this it is drawn over the ask.
  marginBlockEnd: '1',
  color: 'bbs.link',
  '&:visited': { color: 'bbs.linkVisited' },
});

/** Cut by CSS alone, so a screen reader still gets the whole text. */
export const clipped = css({
  truncate: true,
  minWidth: '[0]',
});

/** The ask in full: nowhere else shows it. */
export const detail = css({
  overflowWrap: 'anywhere',
  color: 'text.secondary',
  fontSize: 'sm',
  fontVariantNumeric: 'tabular-nums',
});

/** The time left and the count wrap as one piece. */
export const facts = css({
  whiteSpace: 'nowrap',
});
