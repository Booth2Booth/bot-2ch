import * as styles from './styles.css';

/** An arrowhead whose tip is the end of the line; as a markerStart it points the other way. Take `id` from useId. */
export const ArrowMarker = ({ id }: { readonly id: string }): React.JSX.Element => (
  <marker id={id} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
    <path d="M0 0L10 5L0 10z" className={styles.arrow} />
  </marker>
);
