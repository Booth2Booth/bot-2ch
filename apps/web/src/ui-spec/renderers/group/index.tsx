import type { groupKind } from '@bot-2ch/domain/ui-spec/kinds/group';
import { Children, type ReactElement, type ReactNode } from 'react';
import type { z } from 'zod';
import * as styles from './styles.css';

export type GroupRendererProps = z.output<(typeof groupKind)['props']>;

const wrapItem = (child: ReactNode): ReactElement => <div className={styles.item}>{child}</div>;

export const GroupRenderer = ({ props, children }: { readonly props: GroupRendererProps; readonly children?: ReactNode }): ReactElement => (
  <div className={styles.root}>
    <div className={styles.group} data-direction={props.direction}>
      {Children.map(children, wrapItem)}
    </div>
  </div>
);
