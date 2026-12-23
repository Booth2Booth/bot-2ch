import type { ReactNode } from 'react';
import { UI_RENDERERS, type UIRenderers } from './registry';

const noop = (): ReactNode => null;

const { Text: _text, ...withoutText } = UI_RENDERERS;

// @ts-expect-error every ui kind needs a renderer (Text is missing)
export const missingText: UIRenderers = withoutText;

export const unknownKind: UIRenderers = {
  ...UI_RENDERERS,
  // @ts-expect-error a renderer for a type that is not a ui kind
  Nope: noop,
};

export const wrongProps: UIRenderers = {
  ...UI_RENDERERS,
  // @ts-expect-error a renderer reads the props of its own kind
  Stat: ({ props }: { readonly props: { readonly markdown: string } }) => props.markdown,
};
