import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  padding: '4',
  width: 'full',
  height: 'full',
  alignItems: 'center',
  justifyContent: 'center',
  bg: 'bg.canvas',
});

export const detail = css({
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
  fontSize: 'xs',
  maxHeight: '[300px]',
  overflow: 'auto',
  textAlign: 'left',
  color: 'danger.base',
  bg: 'bg.surface',
  padding: '3',
  borderRadius: 'sm',
  width: 'full',
});
