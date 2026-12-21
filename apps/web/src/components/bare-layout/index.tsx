import type { ReactNode } from 'react';
import { SITE_NAME } from '../../features/route/page';
import * as styles from './styles.css';

/** A page outside the site (the public share page): the site's name, not a way into it. Each route renders its own <main>. */
export const BareLayout = ({ children }: { readonly children: ReactNode }) => (
  <div className={styles.root}>
    <header className={styles.header}>
      <p className={styles.brand}>{SITE_NAME}</p>
    </header>
    {children}
  </div>
);
