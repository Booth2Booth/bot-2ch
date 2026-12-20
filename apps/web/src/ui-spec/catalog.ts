import { defineCatalog } from '@json-render/core';
import { schema } from '@json-render/react/schema';
import type { UIKind } from '@bot-2ch/domain/ui-spec/define-ui-kind';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import type { z } from 'zod';

const toComponent = (kind: UIKind<string, z.ZodType>) => ({
  props: kind.props,
  description: kind.description,
  ...(kind.acceptsChildren ? { slots: ['default'] } : {}),
});

/** The json-render catalog of the ui fence components, built from the domain kinds. Posts are read-only, so it has no actions. */
export const uiCatalog = defineCatalog(schema, {
  components: Object.fromEntries(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, toComponent(kind)])),
  actions: {},
});
