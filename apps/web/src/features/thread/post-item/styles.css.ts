import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  paddingBlock: '3',
  paddingInline: '3',
  scrollMarginBlockStart: '8',
  containerType: 'inline-size',
  minWidth: '[0]',
  '&:target': { bg: 'bbs.targetBg' },
});

export const headerRow = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
});

export const header = css({
  flex: '1',
  minWidth: '[0]',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: '3',
  rowGap: '1',
  fontSize: 'sm',
});

export const no = css({
  fontWeight: 'semibold',
  color: 'text.primary',
});

export const author = css({
  display: 'inline-flex',
  gap: '1',
  color: 'bbs.deleted',
});

export const name = css({
  color: 'bbs.name',
  fontWeight: 'semibold',
});

export const trip = css({
  color: 'bbs.trip',
});

export const time = css({
  color: 'text.muted',
  fontVariantNumeric: 'tabular-nums',
});

export const deleted = css({
  color: 'bbs.deleted',
  fontStyle: 'italic',
});

export const correction = css({
  color: 'text.muted',
  fontSize: 'sm',
});
