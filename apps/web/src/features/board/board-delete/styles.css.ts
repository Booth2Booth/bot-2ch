import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

/** As tall as the first line of the board's title (fontSize xl, line height 1.6), so the row does not grow when the button arrives. */
export const root = cx(
  iconButtonRow({ size: 'lg', edge: 'end' }),
  css({ marginBlock: { base: '[calc((token(fontSizes.xl) * 1.6 - token(sizes.tap)) / 2)]', _finePointer: '[calc((token(fontSizes.xl) * 1.6 - token(sizes.gridButton)) / 2)]' } }),
);
