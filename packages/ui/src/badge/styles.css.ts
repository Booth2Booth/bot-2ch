import { css } from '#styled/css';

export const root = css({
  display: 'inline-block',
  // A grid or flex parent must not stretch it.
  alignSelf: 'start',
  justifySelf: 'start',
  paddingInline: '2',
  fontSize: '2xs',
  fontWeight: 'semibold',
  // A long label wraps rather than widening a phone's page.
  maxWidth: 'full',
  overflowWrap: 'break-word',
  borderRadius: 'sm',
  bg: 'bg.muted',
  color: 'text.secondary',
  '&[data-tone="accent"]': { bg: 'accent.muted', color: 'accent.base' },
  '&[data-tone="ok"]': { bg: 'state.onSubtle', color: 'text.primary' },
  '&[data-tone="danger"]': { bg: 'danger.subtle', color: 'danger.base' },
});
