import { parseUISpec } from '@bot-2ch/domain/ui-spec/validate';
import type { Spec } from '@json-render/core';
import { JSONUIProvider, Renderer } from '@json-render/react';
import { type ReactElement, useMemo } from 'react';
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

/** One ```ui fence of a post: the spec drawn after the same checks as on write, or its source when they fail. */
export const UIFence = ({ spec }: { readonly spec: string }): ReactElement => {
  const parsed = useMemo(() => parseUISpec(spec).map(toRendererSpec), [spec]);
  return parsed.match(
    (rendererSpec) => <SpecView spec={rendererSpec} />,
    () => <SourceView source={spec} />,
  );
};
