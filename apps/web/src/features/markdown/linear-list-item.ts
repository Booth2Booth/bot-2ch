import type { List, ListItem } from 'mdast';
import { type Handler, defaultHandlers } from 'mdast-util-to-hast';

// Each item of a list has blank lines around it when one of them has. The default handler looks through the whole list
// for that at every item; here it is given a list without items that already says so.

const isLooseItem = ({ spread, children }: ListItem): boolean => spread ?? children.length > 1;

const summaryOf = ({ spread, children }: List): List => ({ type: 'list', spread: spread === true || children.some(isLooseItem), children: [] });

const summaries = new WeakMap<List, List>();

/** For remark-rehype: the same `<li>`, in time linear in the list. */
export const linearListItem: Handler = (state, node: ListItem, parent) => {
  if (parent?.type !== 'list') return defaultHandlers.listItem(state, node, parent);
  const summary = summaries.get(parent) ?? summaryOf(parent);
  summaries.set(parent, summary);
  return defaultHandlers.listItem(state, node, summary);
};
