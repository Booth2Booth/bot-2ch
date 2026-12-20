import { css } from '#styled/css';

export const root = css({
  marginBlock: '3',
});

/** A spec that does not pass the checks: its JSON, as the post's code blocks show code. */
export const pre = css({
  maxWidth: 'full',
  marginBlock: '2',
  padding: '3',
  overflowX: 'auto',
  bg: 'bg.subtle',
  lineHeight: 'tight',
});

export const code = css({
  fontFamily: 'code',
  fontSize: 'sm',
});
