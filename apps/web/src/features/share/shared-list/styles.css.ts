import { css } from '#styled/css';

export const list = css({
  listStyleType: 'none',
});

/** The text takes what the buttons leave, at any width: the buttons stay beside it. */
export const row = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  alignItems: 'start',
  columnGap: '2',
  paddingBlock: '2',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
});

export const main = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  minWidth: '[0]',
});

export const title = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'control',
  paddingBlock: '1',
  color: 'bbs.link',
  wordBreak: '[auto-phrase]',
  overflowWrap: 'anywhere',
  '&:visited': { color: 'bbs.linkVisited' },
});

export const meta = css({
  color: 'text.muted',
  fontSize: 'xs',
  fontVariantNumeric: 'tabular-nums',
  overflowWrap: 'anywhere',
});

export const note = css({
  color: 'text.muted',
});
