import { DiagramFrame } from '../_diagram-svg/diagram-frame';
import type { Point } from '../_diagram-svg/graph-layout';
import * as diagramStyles from '../_diagram-svg/styles.css';
import { TextLines } from '../_diagram-svg/text-lines';
import { wrapLabel } from '../_diagram-svg/wrap-label';
import { ChartFrame } from '../chart-frame';
import { erModel, erTable, type ERChartProps, type ERModel } from './model';
import * as styles from './styles.css';

export type { ERChartProps } from './model';

const NO_LEGEND = [] as const;

type Table = ERModel['tables'][number];
type Relation = ERModel['relations'][number];

const pathOf = (points: readonly Point[]): string => points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join('');

const EntityTable = ({ table: { box, header, cells } }: { readonly table: Table }): React.JSX.Element => (
  <g>
    <rect {...box} className={styles.backing} />
    <rect {...box} height={header.height} className={styles.header} />
    <path d={`M${box.x} ${box.y + header.height}h${box.width}`} className={diagramStyles.line} />
    <rect {...box} className={diagramStyles.line} />
    <TextLines block={header.block} x={box.x + box.width / 2} y={box.y + (header.height - header.block.height) / 2} />
    {cells.map(({ block, x, y, anchor }) => (
      <TextLines key={`${x} ${y}`} block={block} x={box.x + x} y={box.y + y} anchor={anchor} />
    ))}
  </g>
);

const RelationTexts = ({ relation: { counts, label } }: { readonly relation: Relation }): React.JSX.Element => (
  <g>
    {counts.map(({ text, box, x, anchor }) => (
      <g key={`${box.x} ${box.y}`}>
        <rect {...box} className={styles.backing} />
        <TextLines block={wrapLabel(text)} x={x} y={box.y} anchor={anchor} />
      </g>
    ))}
    {label !== undefined && (
      <>
        <rect {...label.box} className={styles.backing} />
        <TextLines block={label.block} x={label.box.x + label.box.width / 2} y={label.box.y + (label.box.height - label.block.height) / 2} />
      </>
    )}
  </g>
);

/** Tables with their columns, and the relations between them with a count at each end. */
export const ERChart = (props: ERChartProps): React.JSX.Element => {
  const { width, height, tables, relations } = erModel(props);
  return (
    <ChartFrame title={props.title} legend={NO_LEGEND} table={erTable(props)}>
      <DiagramFrame title={props.title} width={width} height={height}>
        {relations.map(({ points }) => (
          <path key={pathOf(points)} d={pathOf(points)} className={diagramStyles.line} />
        ))}
        {relations.map((relation) => (
          <RelationTexts key={pathOf(relation.points)} relation={relation} />
        ))}
        {tables.map((table) => (
          <EntityTable key={`${table.box.x} ${table.box.y}`} table={table} />
        ))}
      </DiagramFrame>
    </ChartFrame>
  );
};
