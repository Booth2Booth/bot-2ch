import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  padding: '2',
  fontSize: 'xs',
  color: 'text.primary',
  overflowWrap: 'anywhere',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderRadius: 'sm',
  bg: 'accent.subtle',
  borderColor: 'accent.base',
  '&[data-tone="ok"]': { bg: 'state.onSubtle', borderColor: 'state.on' },
  '&[data-tone="danger"]': { bg: 'danger.subtle', borderColor: 'danger.base' },
});

export const heading = css({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '1',
  fontWeight: 'semibold',
});

/** Lets a long title shrink below its longest word. */
export const headingText = css({ minWidth: '[0]' });

export const toneLabel = css({ whiteSpace: 'nowrap' });

export const icon = css({
  // As high as the title's line, which it is centred in.
  width: '[16px]',
  height: '[1lh]',
  flexShrink: '0',
});

export const body = css({
  lineHeight: 'post',
  whiteSpace: 'pre-line',
});
