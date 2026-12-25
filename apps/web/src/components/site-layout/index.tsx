import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useSitePushDeps } from '../../features/push/notify-panel';
import type { PushDeps } from '../../features/push/run';
import { ServiceWorkerStart } from '../../features/pwa/service-worker-start';
import { SiteMenu } from './site-menu';
import { cx } from '#styled/css';
import * as styles from './styles.css';

/** The site header, kept at the top: home, and the menu. */
export const SiteHeader = ({ makePushDeps }: { readonly makePushDeps: () => PushDeps }) => (
  <header className={styles.header}>
    <Link className={styles.brand} to="/">
      bot-2ch
    </Link>
    <SiteMenu makePushDeps={makePushDeps} />
  </header>
);

/** Site header and the page column; each route renders its own <main>. */
export const SiteLayout = ({ children }: { readonly children: ReactNode }) => (
  <div className={cx(styles.root, styles.headed)}>
    <ServiceWorkerStart />
    <SiteHeader makePushDeps={useSitePushDeps()} />
    {children}
  </div>
);
