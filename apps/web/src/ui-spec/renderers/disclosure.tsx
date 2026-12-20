import type { disclosureKind } from '@bot-2ch/domain/ui-spec/kinds/disclosure';
import { Disclosure } from '@bot-2ch/ui/disclosure';
import type { ReactElement, ReactNode } from 'react';
import type { z } from 'zod';

export type DisclosureRendererProps = z.output<(typeof disclosureKind)['props']>;

export const DisclosureRenderer = ({ props, children }: { readonly props: DisclosureRendererProps; readonly children?: ReactNode }): ReactElement => (
  <Disclosure title={props.summary} defaultExpanded={props.open ?? false} level={1}>
    {children}
  </Disclosure>
);
