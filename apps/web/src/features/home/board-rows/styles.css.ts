import { css } from '#styled/css';

export const root = css({
  containerType: 'inline-size',
});

export const list = css({
  listStyleType: 'none',
});

export const row = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: '2',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
});

export const title = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'listRow',
  paddingBlock: '1',
  color: 'bbs.link',
  fontWeight: 'semibold',
  overflowWrap: 'anywhere',
  '&:visited': { color: 'bbs.linkVisited' },
});

export const count = css({
  color: 'text.secondary',
  fontVariantNumeric: 'tabular-nums',
});

export const time = css({
  color: 'text.muted',
  fontSize: 'xs',
  fontVariantNumeric: 'tabular-nums',
  '@container (min-width: 24rem)': { marginInlineStart: 'auto' },
});

export const empty = css({
  color: 'text.muted',
});
