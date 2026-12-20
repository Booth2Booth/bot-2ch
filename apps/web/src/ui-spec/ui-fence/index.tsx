import { parseUISpec } from '@bot-2ch/domain/ui-spec/validate';
import type { Spec } from '@json-render/core';
import { JSONUIProvider, Renderer } from '@json-render/react';
import { type ReactElement, Suspense, useCallback, useMemo, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { FenceFailureProvider } from '../element-guard';
import { FenceFallback } from '../fence-fallback';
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

const logRenderError = (error: unknown) => console.error('[ui-fence]', error);

/** An element that fails in the browser (ElementGuard) takes down only this fence. */
const DrawnSpec = ({ source, spec }: { readonly source: string; readonly spec: Spec }): ReactElement => {
  const [failed, setFailed] = useState(false);
  const handleFailure = useCallback(() => setFailed(true), []);
  if (failed) return <FenceFallback source={source} />;
  return (
    <FenceFailureProvider onFailure={handleFailure}>
      <SpecView spec={spec} />
    </FenceFailureProvider>
  );
};

const CheckedFence = ({ spec }: { readonly spec: string }): ReactElement => {
  const parsed = useMemo(() => parseUISpec(spec).map(toRendererSpec), [spec]);
  return parsed.match(
    (rendererSpec) => <DrawnSpec key={spec} source={spec} spec={rendererSpec} />,
    () => <FenceFallback source={spec} />,
  );
};

/** One ```ui fence of a post: the spec drawn after the same checks as on write, or the fallback when they fail or it
 * throws. On the server only the Suspense boundary catches (React streams its fallback and retries in the browser). */
export const UIFence = ({ spec }: { readonly spec: string }): ReactElement => {
  const resetKeys = useMemo(() => [spec], [spec]);
  const fallback = <FenceFallback source={spec} />;
  return (
    <ErrorBoundary fallback={fallback} onError={logRenderError} resetKeys={resetKeys}>
      <Suspense fallback={fallback}>
        <CheckedFence spec={spec} />
      </Suspense>
    </ErrorBoundary>
  );
};
