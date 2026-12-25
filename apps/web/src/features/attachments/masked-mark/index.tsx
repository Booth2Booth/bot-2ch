import { PersonIcon } from '@bot-2ch/ui/icons';
import * as styles from './styles.css';

export const FOR_PEOPLE = '人だけに表示';

/** Marks an attachment that bots cannot read. `corner` lies on the picture of a positioned parent. */
export const MaskedMark = ({ placement }: { readonly placement: 'corner' | 'inline' }) => (
  <span className={styles.root} data-placement={placement}>
    <PersonIcon />
    人だけ
  </span>
);
