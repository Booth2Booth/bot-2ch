import { css } from '#styled/css';

export const root = css({ display: 'flex', flexDirection: 'column', minWidth: '[0]' });

export const tabList = css({
  display: 'flex',
  gap: '1',
  borderBottomWidth: '1px',
  borderBottomStyle: 'solid',
  borderBottomColor: 'border.subtle',
  // Many tabs scroll inside the list instead of widening the page on narrow screens.
  maxWidth: 'full',
  overflowX: 'auto',
  overflowY: 'hidden',
  // It clips the tabs' touchReach too: under a finger its padding makes room over them, in the space before the list.
  paddingBlockStart: { base: '2', _finePointer: '0' },
  marginBlockStart: { base: '-2', _finePointer: '0' },
});

/** For a tab list of the app's own (home), which merges it. */
export const tabStyle = css.raw({
  display: 'flex',
  alignItems: 'center',
  flexShrink: '0',
  minHeight: 'targetMin',
  justifyContent: 'center',
  paddingInline: '2',
  fontSize: 'xs',
  lineHeight: '[1]',
  touchReach: '2',
  whiteSpace: 'nowrap',
  color: 'text.muted',
  cursor: 'pointer',
  borderBottomWidth: '2px',
  borderBottomStyle: 'solid',
  borderBottomColor: 'transparent',
  // The list clips what is outside it.
  ringInset: 'accent',
  '&[data-hovered]:not([data-selected])': { color: 'text.primary', bg: 'bg.muted' },
  '&[data-selected]': { color: 'text.primary', fontWeight: 'semibold', borderBottomColor: 'accent.base' },
});

export const tab = css(tabStyle);

export const tabPanel = css({ paddingBlock: '2', fontSize: 'xs', minWidth: '[0]', ringInset: 'accent' });
