import type { ComponentRegistry, ComponentRenderProps, ComponentRenderer } from '@json-render/react';
import { createContext, type ReactElement, type ReactNode, use, useCallback } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

// json-render puts a boundary of its own around each element that silently renders nothing. Each element is guarded
// inside it, so a throwing renderer reports to the fence, which then shows its source instead.

const ignoreFailure = (): void => undefined;

const FenceFailureContext = createContext<() => void>(ignoreFailure);

export const FenceFailureProvider = ({ onFailure, children }: { readonly onFailure: () => void; readonly children: ReactNode }): ReactElement => (
  <FenceFailureContext value={onFailure}>{children}</FenceFailureContext>
);

const logRenderError = (error: unknown) => console.error('[ui-fence]', error);

const ElementGuard = ({ children }: { readonly children: ReactNode }): ReactElement => {
  const onFailure = use(FenceFailureContext);
  const handleError = useCallback(
    (error: unknown) => {
      logRenderError(error);
      onFailure();
    },
    [onFailure],
  );
  return (
    <ErrorBoundary fallback={null} onError={handleError}>
      {children}
    </ErrorBoundary>
  );
};

const guardRenderer = (Renderer: ComponentRenderer): ComponentRenderer => {
  const Guarded = (props: ComponentRenderProps) => (
    <ElementGuard>
      <Renderer {...props} />
    </ElementGuard>
  );
  return Guarded;
};

/** The registry with every element renderer inside an ElementGuard. */
export const guardRegistry = (registry: ComponentRegistry): ComponentRegistry => Object.fromEntries(Object.entries(registry).map(([type, Renderer]) => [type, guardRenderer(Renderer)]));
