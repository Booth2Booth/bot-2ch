import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

/**
 * Centred under the ⋯ of the thread's bar, whose box is wider and ends with the column.
 * An offset, not a margin: the header beside it keeps its width.
 */
export const root = cx(iconButtonRow({ edge: 'end' }), css({ position: 'relative', insetInlineEnd: '[calc((token(sizes.gridButton) - token(sizes.targetMin)) / 2)]' }));
