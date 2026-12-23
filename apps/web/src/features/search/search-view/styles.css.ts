import { css } from '#styled/css';

export const form = css({
  display: 'flex',
  alignItems: 'flex-end',
  gap: '2',
  marginBlockEnd: '4',
});

export const field = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  flex: '1',
  minWidth: '[0]',
});

export const label = css({
  fontSize: 'sm',
  color: 'text.secondary',
});

export const input = css({
  minHeight: 'tap',
  paddingInline: '3',
  bg: 'bg.subtle',
  color: 'text.primary',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  ringInset: 'field',
});

export const results = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
});

export const hits = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  listStyleType: 'none',
});

export const hit = css({
  display: 'flex',
});

export const hitBody = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  flex: '1',
  padding: '3',
  bg: 'bg.surface',
});

export const hitTitle = css({
  fontSize: 'base',
  fontWeight: 'semibold',
});

export const hitLink = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'control',
  color: 'bbs.link',
  '&:visited': { color: 'bbs.linkVisited' },
});

export const excerpt = css({
  color: 'text.secondary',
  fontSize: 'sm',
  wordBreak: '[auto-phrase]',
  overflowWrap: 'anywhere',
});

export const status = css({
  color: 'text.muted',
});
