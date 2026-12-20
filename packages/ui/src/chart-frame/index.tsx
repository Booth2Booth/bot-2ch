import { useId, type ReactNode } from 'react';
import * as styles from './styles.css';

const SERIES_COUNT = 8;

type SeriesIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** 0-based series index to the 1-based chart.series.N slot; wraps after eight. */
const seriesSlot = (index: number): SeriesIndex => ((((index % SERIES_COUNT) + SERIES_COUNT) % SERIES_COUNT) + 1) as SeriesIndex;

/** The CSS colour of series `index`, for SVG attributes (`stroke`, `fill`). */
export const chartSeriesColor = (index: number): string => `var(--colors-chart-series-${seriesSlot(index)})`;

/** Pairs each item with its position: the table and legend are static and ordered, and repeated labels are legitimate. */
const positioned = <T,>(items: readonly T[]): readonly { readonly position: number; readonly item: T }[] => items.map((item, position) => ({ position, item }));

export type ChartFrameProps = {
  readonly title: string;
  readonly legend: readonly { readonly name: string; readonly colorIndex: number }[];
  readonly table: { readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] };
  readonly children: ReactNode;
};

export const ChartFrame = ({ title, legend, table, children }: ChartFrameProps): React.JSX.Element => {
  const titleID = useId();
  return (
    <figure aria-labelledby={titleID} className={styles.root}>
      <figcaption id={titleID} className={styles.title}>
        {title}
      </figcaption>
      <div className={styles.plotRoot}>{children}</div>
      <ul className={styles.legendRoot}>
        {positioned(legend).map(({ position, item: entry }) => (
          <li key={position} className={styles.legendItem}>
            <span aria-hidden="true" data-series={seriesSlot(entry.colorIndex)} className={styles.swatch({ series: seriesSlot(entry.colorIndex) })} />
            {entry.name}
          </li>
        ))}
      </ul>
      <details className={styles.details}>
        <summary className={styles.summary}>値を表で見る</summary>
        <div className={styles.tableRoot}>
          <table className={styles.table}>
            <caption className={styles.tableCaption}>{title}</caption>
            <thead>
              <tr>
                {positioned(table.columns).map(({ position, item: column }) => (
                  <th key={position} scope="col" className={styles.headCell}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positioned(table.rows).map(({ position: rowPosition, item: row }) => (
                <tr key={rowPosition}>
                  {positioned(row).map(({ position, item: value }) => (
                    <td key={position} className={styles.cell}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
};
