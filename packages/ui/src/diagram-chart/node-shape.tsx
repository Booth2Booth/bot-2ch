import type { Box } from '../_diagram-svg/graph-layout';
import { CAP, type DiagramShape } from './model';
import * as styles from './styles.css';

type ShapeProps = { readonly box: Box };

const Rect = ({ box, radius = 2, dashed = false }: ShapeProps & { readonly radius?: number; readonly dashed?: boolean }): React.JSX.Element => (
  <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={radius} data-line={dashed ? 'dashed' : undefined} className={styles.nodeOutline} />
);

const Diamond = ({ box: { x, y, width, height } }: ShapeProps): React.JSX.Element => (
  <path d={`M${x + width / 2} ${y}L${x + width} ${y + height / 2}L${x + width / 2} ${y + height}L${x} ${y + height / 2}Z`} className={styles.nodeOutline} />
);

/** A cylinder on its end: the sides and bottom, then the rim over them. */
const Database = ({ box: { x, y, width, height } }: ShapeProps): React.JSX.Element => {
  const radius = width / 2;
  return (
    <>
      <path d={`M${x} ${y + CAP}V${y + height - CAP}A${radius} ${CAP} 0 0 0 ${x + width} ${y + height - CAP}V${y + CAP}`} className={styles.nodeOutline} />
      <ellipse cx={x + radius} cy={y + CAP} rx={radius} ry={CAP} className={styles.nodeOutline} />
    </>
  );
};

/** A cylinder on its side, its open end to the right. */
const Queue = ({ box: { x, y, width, height } }: ShapeProps): React.JSX.Element => {
  const radius = height / 2;
  return (
    <>
      <path d={`M${x + width - CAP} ${y}H${x + CAP}A${CAP} ${radius} 0 0 0 ${x + CAP} ${y + height}H${x + width - CAP}`} className={styles.nodeOutline} />
      <ellipse cx={x + width - CAP} cy={y + radius} rx={CAP} ry={radius} className={styles.nodeOutline} />
    </>
  );
};

/** A head and shoulders over the name, inside a box so that every line ends on an outline. */
const Person = ({ box }: ShapeProps): React.JSX.Element => {
  const center = box.x + box.width / 2;
  return (
    <>
      <Rect box={box} radius={10} />
      <circle cx={center} cy={box.y + 8} r={4} className={styles.nodeOutline} />
      <path d={`M${center - 8} ${box.y + 20}A8 7 0 0 1 ${center + 8} ${box.y + 20}`} className={styles.nodeOutline} />
    </>
  );
};

const DRAWING: Readonly<Record<DiagramShape, (props: ShapeProps) => React.JSX.Element>> = {
  box: ({ box }) => <Rect box={box} />,
  external: ({ box }) => <Rect box={box} dashed />,
  round: ({ box }) => <Rect box={box} radius={box.height / 2} />,
  decision: Diamond,
  database: Database,
  queue: Queue,
  person: Person,
};

export const NodeShape = ({ shape, box }: ShapeProps & { readonly shape: DiagramShape }): React.JSX.Element => {
  const Drawing = DRAWING[shape];
  return <Drawing box={box} />;
};
