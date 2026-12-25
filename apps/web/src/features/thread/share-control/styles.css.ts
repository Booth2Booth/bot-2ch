import { css } from '#styled/css';

/** A globe and 公開中: the state colour with its own text colour (text.onState is AA on state.on). */
export const badge = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  paddingBlock: '1',
  paddingInline: '2',
  borderRadius: 'sm',
  bg: 'state.on',
  color: 'text.onState',
  fontSize: 'xs',
  fontWeight: 'semibold',
  lineHeight: 'tight',
  whiteSpace: 'nowrap',
  flexShrink: '0',
  // The 12 px globe in a square of 20: the gap puts the words past its edge, where they are cut.
  '&[data-compact]': { width: '[20px]', height: '[20px]', padding: '[4px]', gap: '[4px]', overflow: 'hidden' },
});

/** A line of its own under the buttons. */
export const error = css({
  paddingBlockEnd: '1',
  textAlign: 'end',
  fontSize: 'sm',
  color: 'text.primary',
});
