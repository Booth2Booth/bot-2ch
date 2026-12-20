import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { describe, expect, it } from 'vitest';
import { uiCatalog } from './catalog';

describe('uiCatalog', () => {
  it('lists every ui kind by its type', () => {
    expect(uiCatalog.componentNames.toSorted()).toEqual(Object.keys(UI_KIND_BY_TYPE).toSorted());
  });

  it('carries each kind props schema and description', () => {
    for (const kind of Object.values(UI_KIND_BY_TYPE)) {
      expect(uiCatalog.data.components[kind.type]).toMatchObject({ props: kind.props, description: kind.description });
    }
  });

  it('gives a default slot only to the kinds that accept children', () => {
    const slotted = Object.values(UI_KIND_BY_TYPE).filter((kind) => uiCatalog.data.components[kind.type]?.slots !== undefined);
    expect(slotted.map((kind) => kind.type).toSorted()).toEqual(['Disclosure', 'Group']);
    expect(uiCatalog.data.components['Group']?.slots).toEqual(['default']);
  });

  it('has no actions', () => {
    expect(uiCatalog.actionNames).toEqual([]);
  });
});
