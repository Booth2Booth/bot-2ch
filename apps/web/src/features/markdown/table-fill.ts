import type { Nodes, Root, Table } from 'mdast';

// GFM fills a row shorter than the header with empty cells, so 3 KB of source can ask for 320 000 of them.
// The fill goes up to the length of `align`: without it a table keeps its rows as written, only short.

/** Empty cells any table may be filled with; past that, at most as many as it has written cells. */
export const MAX_FILLED_CELLS = 64;

const fillsTooMuch = (table: Table, columns: number): boolean => {
  const written = table.children.reduce((sum, row) => sum + Math.min(row.children.length, columns), 0);
  return columns * table.children.length - written > Math.max(written, MAX_FILLED_CELLS);
};

const capTable = (table: Table): Table => {
  if (!table.align || !fillsTooMuch(table, table.align.length)) return table;
  const { align: _align, ...rest } = table;
  return rest;
};

const mapNode = (node: Nodes): Nodes => {
  if (node.type === 'table') return capTable(node);
  return 'children' in node ? ({ ...node, children: node.children.map((child: Nodes) => mapNode(child)) } as Nodes) : node;
};

/** remark plugin: what a table renders to stays in proportion to its source. */
export const remarkTableFillCap =
  () =>
  (tree: Root): Root =>
    mapNode(tree) as Root;
