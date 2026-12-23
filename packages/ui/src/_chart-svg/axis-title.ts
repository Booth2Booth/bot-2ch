import { cellsOf, truncateLabel } from './truncate';

export type AxisLabel = { readonly label: string; readonly unit?: string | undefined };

export const axisTitle = ({ label, unit }: AxisLabel): string => (unit === undefined ? label : `${label} (${unit})`);

const AXIS_TITLE_CELLS = 48;

/** The title drawn on the axis, which says where its ticks count from; a long label is cut, the base never is. */
export const drawnAxisTitle = (axis: AxisLabel, base: number | undefined): string => {
  const suffix = base === undefined ? '' : `・${base} からの差`;
  return `${truncateLabel(axisTitle(axis), AXIS_TITLE_CELLS - cellsOf(suffix))}${suffix}`;
};
