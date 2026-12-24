import { useId } from 'react';
import { ArrowMarker } from '../_diagram-svg/arrow-marker';
import { DiagramFrame } from '../_diagram-svg/diagram-frame';
import * as line from '../_diagram-svg/styles.css';
import { TextLines } from '../_diagram-svg/text-lines';
import { ChartFrame } from '../chart-frame';
import { diagramModel, diagramTable, PADDING, type DiagramChartProps, type DiagramModel } from './model';
import { NodeShape } from './node-shape';
import * as styles from './styles.css';

export type { DiagramChartProps, DiagramShape } from './model';

const NO_LEGEND = [] as const;

type Edge = DiagramModel['edges'][number];

const Connector = ({ edge: { points, line: style, arrow }, marker }: { readonly edge: Edge; readonly marker: string }): React.JSX.Element => (
  <path
    d={points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join('')}
    data-edge=""
    data-line={style === 'dashed' ? 'dashed' : undefined}
    markerStart={arrow === 'both' ? marker : undefined}
    markerEnd={arrow === 'none' ? undefined : marker}
    className={line.line}
  />
);

const EdgeLabel = ({ label: { box, block } }: { readonly label: NonNullable<Edge['label']> }): React.JSX.Element => (
  <>
    <rect x={box.x} y={box.y} width={box.width} height={box.height} className={styles.labelBack} />
    <TextLines block={block} x={box.x + box.width / 2} y={box.y + (box.height - block.height) / 2} />
  </>
);

/** Frames, then lines, then nodes, and last the words that must stay readable over a line. */
export const DiagramChart = (props: DiagramChartProps): React.JSX.Element => {
  const { title } = props;
  const { width, height, nodes, groups, edges } = diagramModel(props);
  const arrowID = useId();
  const marker = `url(#${arrowID})`;
  return (
    <ChartFrame title={title} legend={NO_LEGEND} table={diagramTable(props)}>
      <DiagramFrame title={title} width={width} height={height}>
        <defs>
          <ArrowMarker id={arrowID} />
        </defs>
        {groups.map(({ box }, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a static drawing in the order given; ids are not used as keys
          <rect key={index} x={box.x} y={box.y} width={box.width} height={box.height} rx={8} data-group="" className={styles.groupFrame} />
        ))}
        {edges.map((edge, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a static drawing in the order given; lines have no identity
          <Connector key={index} edge={edge} marker={marker} />
        ))}
        {nodes.map(({ shape, box, block, textX, textTop }, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a static drawing in the order given; ids are not used as keys
          <g key={index} data-shape={shape}>
            <NodeShape shape={shape} box={box} />
            <TextLines block={block} x={box.x + textX} y={box.y + textTop} />
          </g>
        ))}
        {edges.map(({ label }, index) =>
          // oxlint-disable-next-line react/no-array-index-key -- a static drawing in the order given; lines have no identity
          label === undefined ? null : <EdgeLabel key={index} label={label} />,
        )}
        {groups.map(({ box, block }, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a static drawing in the order given; ids are not used as keys
          <g key={index}>
            <rect x={box.x + PADDING.x - 4} y={box.y + PADDING.y / 2} width={block.width + 8} height={block.height} className={styles.labelBack} />
            <TextLines block={block} x={box.x + PADDING.x} y={box.y + PADDING.y / 2} anchor="start" />
          </g>
        ))}
      </DiagramFrame>
    </ChartFrame>
  );
};
