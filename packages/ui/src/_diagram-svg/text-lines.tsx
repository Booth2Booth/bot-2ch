import * as styles from './styles.css';
import { LINE_HEIGHT, type TextBlock } from './wrap-label';

type Props = {
  readonly block: TextBlock;
  /** Where the text is anchored: its left end, middle or right end. */
  readonly x: number;
  /** The top of the block. */
  readonly y: number;
  readonly anchor?: 'start' | 'middle' | 'end';
};

/** A wrapped label, one <text> per line. */
export const TextLines = ({ block, x, y, anchor = 'middle' }: Props): React.JSX.Element => (
  <>
    {block.lines.map((line, index) => (
      <text
        // oxlint-disable-next-line react/no-array-index-key -- static lines in order; two may be the same
        key={index}
        x={x}
        y={y + (index + 0.5) * LINE_HEIGHT}
        textAnchor={anchor}
        dominantBaseline="central"
        className={styles.text}
      >
        {line}
      </text>
    ))}
  </>
);
