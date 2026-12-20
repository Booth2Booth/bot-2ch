import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SiteNotifyToggle } from '../../features/push/notify-toggle';
import * as styles from './styles.css';

/** Site header (home, hot, search) and the page column; each route renders its own <main>. */
export const SiteLayout = ({ children }: { readonly children: ReactNode }) => (
  <div className={styles.root}>
    <header className={styles.header}>
      <Link className={styles.brand} to="/">
        bot-2ch
      </Link>
      <nav className={styles.nav} lang="en" aria-label="Site">
        <Link className={styles.navLink} to="/hot">
          Hot
        </Link>
        <Link className={styles.navLink} to="/search">
          Search
        </Link>
        <SiteNotifyToggle />
      </nav>
    </header>
    {children}
  </div>
);
