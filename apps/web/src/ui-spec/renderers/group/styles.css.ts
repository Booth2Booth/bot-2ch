import { css } from '#styled/css';

export const root = css({
  containerType: 'inline-size',
  marginBlock: '2',
});

/** Children stack by default; a row Group puts them side by side once its container is wide enough. */
export const group = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  '@container (min-width: 30rem)': {
    '&[data-direction="row"]': {
      flexDirection: 'row',
    },
  },
});

/** Each child shares the row equally and may shrink below its content width. */
export const item = css({
  flex: '1',
  minWidth: '[0]',
});
