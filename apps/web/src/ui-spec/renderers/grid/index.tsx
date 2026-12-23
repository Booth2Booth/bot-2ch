import type { gridKind } from '@bot-2ch/domain/ui-spec/kinds/grid';
import type { ReactElement, ReactNode } from 'react';
import type { z } from 'zod';
import * as styles from './styles.css';

export type GridRendererProps = z.output<(typeof gridKind)['props']>;

export const GridRenderer = ({ props, children }: { readonly props: GridRendererProps; readonly children?: ReactNode }): ReactElement => (
  <div className={styles.root}>
    <div className={styles.grid} data-columns={props.columns}>
      {children}
    </div>
  </div>
);
