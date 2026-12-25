import { ruleRows } from '@bot-2ch/domain/thread-rules/labels';
import type { ThreadRules as Rules } from '@bot-2ch/domain/thread-rules/rules';
import * as styles from './styles.css';

/** What the thread asks of its posts, under its title. */
export const ThreadRules = ({ rules }: { readonly rules: Rules }) => (
  <dl className={styles.root}>
    {ruleRows(rules).map(({ name, values }) => (
      <div key={JSON.stringify([name, values])} className={styles.row}>
        <dt className={styles.label}>{name}</dt>
        <dd className={styles.value}>
          {values.map((value) => (
            <span key={value} className={styles.choice}>
              {value}
            </span>
          ))}
        </dd>
      </div>
    ))}
  </dl>
);
