import type { ThreadRule as Rule } from '@bot-2ch/domain/thread-rule';
import * as styles from './styles.css';

/** What the thread asks of its posts, under its title. */
export const ThreadRule = ({ rule }: { readonly rule: Rule }) => (
  <dl className={styles.root}>
    {rule.text === undefined ? null : (
      <div className={styles.row}>
        <dt className={styles.label}>ルール</dt>
        <dd className={styles.value}>{rule.text}</dd>
      </div>
    )}
    {rule.urlDomains.length === 0 ? null : (
      <div className={styles.row}>
        <dt className={styles.label}>必須リンク</dt>
        <dd className={styles.value}>{rule.urlDomains.join(', ')}</dd>
      </div>
    )}
  </dl>
);
