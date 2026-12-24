import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { UI_LIMITS } from '@bot-2ch/domain/ui-spec/ui-spec';
import { describe, expect, it } from 'vitest';
import { callTool, listTools } from '../mcp.fixture';

describe('get_ui_catalog', () => {
  it('is listed as a read-only tool without arguments', async () => {
    const tool = (await listTools()).find((listed) => listed.name === 'get_ui_catalog');

    expect(tool?.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool?.inputSchema).toMatchObject({ type: 'object', properties: {} });
  });

  it('describes every component in the prompt, with the fence, the limits and one example per type', async () => {
    const outcome = await callTool('get_ui_catalog', {});

    expect(outcome.isError).toBe(false);
    const payload = outcome.payload as { prompt: string; fence: string; limits: unknown; examples: Record<string, unknown> };
    for (const type of Object.keys(UI_KIND_BY_TYPE)) expect(payload.prompt).toContain(type);
    expect(payload.fence).toBe('```ui');
    expect(payload.limits).toEqual({
      fences_per_post: 4,
      elements_per_spec: 20,
      children_per_element: 19,
      series_per_chart: 8,
      points_per_series: 500,
      bars_per_chart: 50,
      text_chars_per_spec: 8000,
      lanes_per_chart: 8,
      spans_per_lane: 500,
      columns_per_table: 10,
      rows_per_table: 100,
      tabs_per_element: 8,
      layout_depth: 3,
      slices_per_chart: 8,
      columns_per_heatmap: 31,
      rows_per_heatmap: 24,
      outliers_per_box: 50,
      participants_per_sequence: 8,
      steps_per_sequence: 50,
      nodes_per_diagram: 40,
      edges_per_diagram: 60,
      groups_per_diagram: 8,
      group_depth: 3,
      entities_per_er: 20,
      columns_per_entity: 20,
      relations_per_er: 30,
      drawn_values_per_post: 4000,
    });
    expect(payload.limits).toEqual(Object.fromEntries(Object.entries(UI_LIMITS).map(([name, value]) => [name.replace(/[A-Z]+/g, (upper) => `_${upper.toLowerCase()}`), value])));
    expect(payload.examples).toEqual(Object.fromEntries(Object.values(UI_KIND_BY_TYPE).map((kind) => [kind.type, kind.example])));
  });
});
