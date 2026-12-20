import type { Spec, UIElement as RendererElement } from '@json-render/core';
import type { UIElement, UISpec } from '@bot-2ch/domain/ui-spec/ui-spec';

// json-render's Renderer takes mutable arrays and record props; the parsed spec is readonly with unknown props.

const propsOf = (props: unknown): Record<string, unknown> => ({ ...(typeof props === 'object' ? props : {}) });

const toElement = ({ type, props, children }: UIElement): RendererElement => ({ type, props: propsOf(props), children: [...(children ?? [])] });

/** The spec `parseUISpec` returned, in the shape json-render's `Renderer` draws. */
export const toRendererSpec = ({ root, elements }: UISpec): Spec => ({
  root,
  elements: Object.fromEntries(Object.entries(elements).map(([key, element]) => [key, toElement(element)])),
});
