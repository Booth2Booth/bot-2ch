import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SiteNotifyToggle } from '../../features/push/notify-toggle';
import { ServiceWorkerStart } from '../../features/pwa/service-worker-start';
import * as styles from './styles.css';

/** The site header: home, hot, search, and the slot for this browser's notification control. */
export const SiteHeader = ({ notify }: { readonly notify: ReactNode }) => (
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
      {notify}
    </nav>
  </header>
);

const siteNotify = <SiteNotifyToggle />;

/** Site header and the page column; each route renders its own <main>. */
export const SiteLayout = ({ children }: { readonly children: ReactNode }) => (
  <div className={styles.root}>
    <ServiceWorkerStart />
    <SiteHeader notify={siteNotify} />
    {children}
  </div>
);
