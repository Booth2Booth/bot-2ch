import { css } from '#styled/css';

export const root = css({ containerType: 'inline-size' });

/** One column on a phone, at most two on a medium container, then as many as the spec asks for. */
export const grid = css({
  display: 'grid',
  gridTemplateColumns: '[minmax(0, 1fr)]',
  gap: '3',
  '@container (min-width: 30rem)': { gridTemplateColumns: '[repeat(2, minmax(0, 1fr))]' },
  '@container (min-width: 42rem)': {
    '&[data-columns="3"]': { gridTemplateColumns: '[repeat(3, minmax(0, 1fr))]' },
    '&[data-columns="4"]': { gridTemplateColumns: '[repeat(4, minmax(0, 1fr))]' },
  },
});
