import { css } from '#styled/css';

export const root = css({
  display: 'inline-flex',
  // A grid or flex parent must not stretch it.
  alignSelf: 'start',
  justifySelf: 'start',
  alignItems: 'center',
  paddingInline: '2',
  fontSize: 'xs',
  fontWeight: 'semibold',
  whiteSpace: 'nowrap',
  borderRadius: 'sm',
  bg: 'bg.muted',
  color: 'text.secondary',
  '&[data-tone="accent"]': { bg: 'accent.muted', color: 'accent.base' },
  '&[data-tone="ok"]': { bg: 'state.onSubtle', color: 'text.primary' },
  '&[data-tone="danger"]': { bg: 'danger.subtle', color: 'danger.base' },
});
