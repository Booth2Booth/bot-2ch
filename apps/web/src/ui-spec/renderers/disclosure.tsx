import type { disclosureKind } from '@bot-2ch/domain/ui-spec/kinds/disclosure';
import { Disclosure } from '@bot-2ch/ui/disclosure';
import { createContext, type ReactElement, type ReactNode, use } from 'react';
import type { z } from 'zod';

export type DisclosureRendererProps = z.output<(typeof disclosureKind)['props']>;

/** How many Disclosures enclose this one; the ui component has a header level for the top one and one for nested ones. */
const DepthContext = createContext(0);

export const DisclosureRenderer = ({ props, children }: { readonly props: DisclosureRendererProps; readonly children?: ReactNode }): ReactElement => {
  const depth = use(DepthContext);
  return (
    <Disclosure title={props.summary} defaultExpanded={props.open ?? false} level={depth === 0 ? 1 : 2}>
      <DepthContext value={depth + 1}>{children}</DepthContext>
    </Disclosure>
  );
};
