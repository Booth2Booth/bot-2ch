import { css } from '#styled/css';

export const root = css({
  containerType: 'inline-size',
  bg: 'bg.surface',
});

export const head = css({ position: 'relative' });

/** On the row's lower edge, over it: the row keeps its size. */
export const busy = css({
  position: 'absolute',
  insetInline: '0',
  bottom: '0',
  height: '[2px]',
  bg: 'accent.base',
  animation: 'loading',
  pointerEvents: 'none',
  _motionReduce: { animation: '[none]' },
});

/** Every line inside is one line, so the folded row keeps its height whatever the name or the count. */
export const trigger = css({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  alignItems: 'center',
  columnGap: '2',
  width: 'full',
  minHeight: 'control',
  paddingBlock: '1',
  paddingInline: '3',
  bg: 'transparent',
  color: 'text.primary',
  fontSize: 'sm',
  textAlign: 'start',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.hover' },
});

export const arrow = css({
  width: '[0]',
  height: '[0]',
  borderInline: '[4px solid transparent]',
  borderBlockStart: '[5px solid currentColor]',
  color: 'text.muted',
  transform: 'rotate(-90deg)',
  '[aria-expanded="true"] > &': { transform: 'rotate(0deg)' },
});

export const facts = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: '[0]',
  '@container (min-width: 36rem)': { flexDirection: 'row', alignItems: 'baseline', columnGap: '4' },
});

export const headline = css({
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: '2',
  flexShrink: '0',
  whiteSpace: 'nowrap',
});

export const range = css({
  fontWeight: 'semibold',
  fontVariantNumeric: 'tabular-nums',
});

/** Read out and not drawn: what the count counts, and that the text is being read. */
export const spoken = css({ srOnly: true });

/** Wide enough for `+999 件`: a new digit moves nothing around it. */
export const count = css({
  display: 'inline-block',
  minWidth: '[calc(4.5ch + 1.25em)]',
  textAlign: 'center',
  fontVariantNumeric: 'tabular-nums',
});

export const byline = css({
  display: 'flex',
  columnGap: '1',
  minWidth: '[0]',
  whiteSpace: 'nowrap',
  fontSize: 'xs',
  '@container (min-width: 36rem)': { marginInlineStart: 'auto' },
});

/** The only part that gives way: a long name is cut, the trip and the time stay whole. */
export const name = css({
  minWidth: '[0]',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  color: 'bbs.name',
  fontWeight: 'semibold',
});

export const trip = css({
  flexShrink: '0',
  color: 'bbs.trip',
});

export const time = css({
  flexShrink: '0',
  color: 'text.muted',
  fontVariantNumeric: 'tabular-nums',
});

export const panel = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  paddingInline: '3',
  paddingBlockEnd: '2',
});

/** Reserved while the text is read, and kept when it is shorter or fails; what is known at opening takes its own height. */
export const text = css({
  minWidth: '[0]',
  '&[data-reserved]': { minHeight: '[12rem]' },
});

export const deleted = css({
  marginBlock: '2',
  color: 'danger.base',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
});

export const status = css({
  marginBlock: '2',
  color: 'text.muted',
  fontSize: 'sm',
});

export const failure = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
});

export const retry = css({
  minHeight: 'control',
  paddingInline: '3',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  color: 'bbs.link',
  fontSize: 'sm',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.hover' },
});

export const readOn = css({
  display: 'inline-flex',
  alignItems: 'center',
  alignSelf: 'flex-start',
  minHeight: 'control',
  color: 'bbs.link',
  fontSize: 'sm',
});

export const upToDate = css({
  display: 'flex',
  alignItems: 'center',
  minHeight: 'control',
  color: 'text.muted',
  fontSize: 'sm',
});
