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
});

export const tab = css({
  display: 'flex',
  alignItems: 'center',
  flexShrink: '0',
  minHeight: 'tap',
  minWidth: 'tap',
  justifyContent: 'center',
  paddingInline: '3',
  fontSize: 'sm',
  whiteSpace: 'nowrap',
  color: 'text.muted',
  cursor: 'pointer',
  borderBottomWidth: '2px',
  borderBottomStyle: 'solid',
  borderBottomColor: 'transparent',
  // The list clips what is outside it.
  ringInset: 'accent',
  '@media (pointer: fine)': { minHeight: '[2rem]' },
  '&[data-hovered]:not([data-selected])': { color: 'text.primary', bg: 'bg.muted' },
  '&[data-selected]': { color: 'text.primary', fontWeight: 'semibold', borderBottomColor: 'accent.base' },
});

export const tabPanel = css({ paddingBlockStart: '3', minWidth: '[0]', ringInset: 'accent' });
