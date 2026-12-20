import { parseUISpec } from '@bot-2ch/domain/ui-spec/validate';
import type { Spec } from '@json-render/core';
import { JSONUIProvider, Renderer } from '@json-render/react';
import { type ReactElement, useCallback, useMemo, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { FenceFailureProvider } from '../element-guard';
import { uiRegistry } from '../registry';
import { toRendererSpec } from '../renderer-spec';
import * as styles from './styles.css';

const SpecView = ({ spec }: { readonly spec: Spec }): ReactElement => (
  <div className={styles.root}>
    <JSONUIProvider registry={uiRegistry}>
      <Renderer spec={spec} registry={uiRegistry} />
    </JSONUIProvider>
  </div>
);

const SourceView = ({ source }: { readonly source: string }): ReactElement => (
  <pre className={styles.pre}>
    <code className={styles.code}>{source}</code>
  </pre>
);

const logRenderError = (error: unknown) => console.error('[ui-fence]', error);

/** An element that fails (ElementGuard) or the renderer itself throwing takes down only this fence: it shows its source. */
const DrawnSpec = ({ source, spec }: { readonly source: string; readonly spec: Spec }): ReactElement => {
  const [failed, setFailed] = useState(false);
  const handleFailure = useCallback(() => setFailed(true), []);
  const fallback = <SourceView source={source} />;
  if (failed) return fallback;
  return (
    <ErrorBoundary fallback={fallback} onError={logRenderError}>
      <FenceFailureProvider onFailure={handleFailure}>
        <SpecView spec={spec} />
      </FenceFailureProvider>
    </ErrorBoundary>
  );
};

/** One ```ui fence of a post: the spec drawn after the same checks as on write, or its source when they fail. */
export const UIFence = ({ spec }: { readonly spec: string }): ReactElement => {
  const parsed = useMemo(() => parseUISpec(spec).map(toRendererSpec), [spec]);
  return parsed.match(
    (rendererSpec) => <DrawnSpec key={spec} source={spec} spec={rendererSpec} />,
    () => <SourceView source={spec} />,
  );
};
