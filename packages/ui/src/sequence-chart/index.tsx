import { useId } from 'react';
import { ArrowMarker } from '../_diagram-svg/arrow-marker';
import { DiagramFrame } from '../_diagram-svg/diagram-frame';
import * as diagram from '../_diagram-svg/styles.css';
import { TextLines } from '../_diagram-svg/text-lines';
import { ChartFrame } from '../chart-frame';
import { sequenceModel, sequenceTable, type SequenceInput, type SequenceModel } from './model';
import * as styles from './styles.css';

export type SequenceChartProps = SequenceInput & { readonly title: string };

type HeadProps = { readonly head: SequenceModel['heads'][number] };
type Row = SequenceModel['rows'][number];

const Head = ({ head: { x, block, frame, text } }: HeadProps): React.JSX.Element => (
  <g data-part="participant">
    <rect {...frame} className={styles.frame} />
    <TextLines block={block} x={x} y={text.y} />
  </g>
);

const FOLD = 8;

/** A sheet with its top right corner folded, unlike the plain box of a participant. */
const notePath = ({ x, y, width, height }: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): string =>
  `M${x} ${y}h${width - FOLD}l${FOLD} ${FOLD}v${height - FOLD}h${-width}zM${x + width - FOLD} ${y}v${FOLD}h${FOLD}`;

const StepRow = ({ row, markerEnd }: { readonly row: Row; readonly markerEnd: string }): React.JSX.Element => {
  const { block, text } = row;
  switch (row.kind) {
    case 'message':
      return (
        <g data-part="message">
          <rect {...text} className={styles.labelGround} />
          <TextLines block={block} x={text.x + text.width / 2} y={text.y} />
          <line x1={row.from} x2={row.to} y1={row.y} y2={row.y} data-line={row.line} markerEnd={markerEnd} className={diagram.line} />
        </g>
      );
    case 'self':
      return (
        <g data-part="self">
          <TextLines block={block} x={text.x} y={text.y} anchor="start" />
          <path d={`M${row.x} ${row.y}h${row.loop.width}v${row.loop.height}H${row.x}`} data-line={row.line} markerEnd={markerEnd} className={diagram.line} />
        </g>
      );
    case 'note':
      return (
        <g data-part="note">
          <path d={notePath(row.frame)} className={styles.frame} />
          <TextLines block={block} x={text.x + text.width / 2} y={text.y} />
        </g>
      );
  }
};

const NO_LEGEND = [] as const;

export const SequenceChart = ({ title, participants, steps }: SequenceChartProps): React.JSX.Element => {
  const markerID = useId();
  const model = sequenceModel({ participants, steps });
  return (
    <ChartFrame title={title} legend={NO_LEGEND} table={sequenceTable({ participants, steps })}>
      <DiagramFrame title={title} width={model.width} height={model.height}>
        <defs>
          <ArrowMarker id={markerID} />
        </defs>
        {model.heads.map(({ x }) => (
          <line key={x} data-part="lifeline" x1={x} x2={x} y1={model.lifeline.top} y2={model.lifeline.bottom} className={styles.lifeline} />
        ))}
        {model.heads.map((head) => (
          <Head key={head.x} head={head} />
        ))}
        {model.rows.map((row) => (
          <StepRow key={row.text.y} row={row} markerEnd={`url(#${markerID})`} />
        ))}
      </DiagramFrame>
    </ChartFrame>
  );
};
