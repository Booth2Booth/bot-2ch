import { Button } from '../button';
import * as styles from './styles.css';

export type ErrorFallbackProps = { readonly error: unknown; readonly resetErrorBoundary: () => void };

const serializeError = (error: unknown): string => {
  if (error instanceof Error) return `${error.message}\n\n${error.stack ?? ''}`;
  try {
    return JSON.stringify(error, null, 2);
  } catch {
    return String(error);
  }
};

export const ErrorFallback = ({ error, resetErrorBoundary }: ErrorFallbackProps): React.JSX.Element => {
  const detail = serializeError(error);
  return (
    <div className={styles.root}>
      <pre className={styles.detail}>{detail}</pre>
      <Button onPress={resetErrorBoundary}>Retry</Button>
    </div>
  );
};
