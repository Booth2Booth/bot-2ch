import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

export const list = css({
  listStyleType: 'none',
});

/** The text takes what the buttons leave, at any width: the buttons stay beside it. */
export const row = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  alignItems: 'start',
  // Under a finger the invisible part of the first target is gap enough.
  columnGap: { base: '0', _finePointer: '2' },
  paddingBlock: '2',
  borderBlockEndWidth: '1px',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border.subtle',
});

/** Level with the title's first line, which is `listRow` high. */
export const actions = cx(iconButtonRow({ edge: 'end' }), css({ marginBlockStart: { base: '0', _finePointer: '[calc((token(sizes.listRow) - token(sizes.targetMin)) / 2)]' } }));

export const main = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  minWidth: '[0]',
});

export const title = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'listRow',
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
