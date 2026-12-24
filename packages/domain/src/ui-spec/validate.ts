import { validateSpec, type Spec, type SpecIssue } from '@json-render/core';
import { err, ok, Result } from 'neverthrow';
import type { z } from 'zod';

import { MAX_LISTED_ISSUES, ValidationError, type ValidationIssue } from '../errors';
import type { UIKind } from './define-ui-kind';
import { findUIFences, type UIFenceBlock } from './fences';
import { UI_KIND_BY_TYPE } from './ui-kinds';
import { UI_LIMITS, uiSpecShapeSchema, type UIElement, type UISpec } from './ui-spec';

const KINDS: Readonly<Record<string, UIKind<string, z.ZodType>>> = UI_KIND_BY_TYPE;

const mapValues = (record: Readonly<Record<string, UIElement>>, fn: (element: UIElement) => UIElement): Record<string, UIElement> =>
  Object.fromEntries(Object.entries(record).map(([key, element]) => [key, fn(element)]));

const issue = (path: string, message: string): ValidationIssue => ({ path, message });
const joinPath = (parent: string, child: string): string => (child === '' ? parent : `${parent}.${child}`);
const zodPath = (path: readonly PropertyKey[]): string => path.map(String).join('.');

const parseJSON = Result.fromThrowable(
  (source: string): unknown => JSON.parse(source),
  () => issue('', 'not valid JSON'),
);

const kindOf = (type: string): UIKind<string, z.ZodType> | undefined => (Object.hasOwn(KINDS, type) ? KINDS[type] : undefined);

const atElement = (key: string | undefined): string => `elements.${key}`;
const SPEC_ISSUE_PATH: Readonly<Record<SpecIssue['code'], (key: string | undefined) => string>> = {
  missing_root: () => 'root',
  root_not_found: () => 'root',
  empty_spec: () => 'elements',
  orphaned_element: () => 'elements',
  missing_child: (key) => `${atElement(key)}.children`,
  invalid_visible: atElement,
  repeat_without_children: atElement,
  repeat_item_outside_scope: atElement,
  repeat_state_mismatch: atElement,
  repeat_limit_exceeded: atElement,
  visible_in_props: atElement,
  on_in_props: atElement,
  repeat_in_props: atElement,
  watch_in_props: atElement,
};

const objectProps = (element: UIElement): UIElement => ({
  ...element,
  props: typeof element.props === 'object' ? element.props : {},
});

// The elements have no prototype, so a root or child named `constructor` is not found by validateSpec's lookups.
// The cast is safe: UISpec has the same shape as json-render's Spec, whose element type is wider.
const toJSONRenderSpec = (spec: UISpec): Spec => ({ ...spec, elements: Object.setPrototypeOf(mapValues(spec.elements, objectProps), null) }) as Spec;

// validateSpec throws on a primitive props; the kind's schema reports that one.
// Every issue it returns rejects the spec: its only warning is an unreachable (orphaned) element.
const structureIssues = (spec: UISpec): readonly ValidationIssue[] =>
  validateSpec(toJSONRenderSpec(spec), { checkOrphans: true }).issues.map(({ code, elementKey, message }) => issue(SPEC_ISSUE_PATH[code](elementKey), message));

const childIDs = (element: UIElement): readonly string[] => element.children ?? [];
const ELEMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const { elementsPerSpec, childrenPerElement, layoutDepth } = UI_LIMITS;

const recordOf = (value: unknown): object => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {});
const fieldOf = (value: unknown, key: string): unknown => Reflect.get(recordOf(value), key);
const entriesOf = (value: unknown): readonly (readonly [string, unknown])[] => Object.entries(recordOf(value));
const lengthOf = (value: unknown): number => (Array.isArray(value) ? value.length : 0);

// Runs before anything else, the shape check too, so a huge spec costs no more than counting its keys and its children arrays.
const sizeIssues = (json: unknown): readonly ValidationIssue[] => {
  const elements = entriesOf(fieldOf(json, 'elements'));
  if (elements.length > elementsPerSpec) return [issue('elements', `at most ${elementsPerSpec} elements per spec`)];
  if (!elements.every(([key]) => ELEMENT_ID.test(key))) return [issue('elements', 'element ids must match [A-Za-z0-9_-]{1,64}')];
  return elements
    .filter(([, element]) => lengthOf(fieldOf(element, 'children')) > childrenPerElement)
    .map(([key]) => issue(`${atElement(key)}.children`, `at most ${childrenPerElement} children per element`));
};

const checkSize = (json: unknown): Result<unknown, readonly ValidationIssue[]> => {
  const oversized = sizeIssues(json);
  return oversized.length > 0 ? err(oversized) : ok(json);
};

/** The items parsed in order, without those that follow once the issues fill a ValidationError. */
const parseEach = <I, T>(items: readonly I[], parse: (item: I, index: number) => Result<T, readonly ValidationIssue[]>): Result<T[], readonly ValidationIssue[]> => {
  let found = 0;
  const results = items.flatMap((item, index) => {
    if (found >= MAX_LISTED_ISSUES) return [];
    const result = parse(item, index);
    found = found + (result.isErr() ? result.error.length : 0);
    return [result];
  });
  return Result.combineWithAllErrors(results).mapErr((failed) => failed.flat());
};

const referencedIDs = (spec: UISpec): readonly string[] => Object.values(spec.elements).flatMap(childIDs);

// A tree rooted at `root`: every other element is referenced exactly once. This also rules out cycles (a cycle
// is either through the root, or unreachable and reported as an orphan).
const treeIssues = (spec: UISpec): readonly ValidationIssue[] => {
  const referenced = referencedIDs(spec);
  const rootIssues = referenced.includes(spec.root) ? [issue('elements', 'the root element must not be a child of another element')] : [];
  const sharedIssues = Object.entries(spec.elements).flatMap(([key, element]) =>
    [...new Set(childIDs(element))]
      .filter((child) => referenced.filter((id) => id === child).length > 1 && child !== spec.root)
      .map((child) => issue(`${atElement(key)}.children`, `element "${child}" is referenced more than once`)),
  );
  return [...rootIssues, ...sharedIssues];
};

const childrenIssues = (key: string, element: UIElement, kind: UIKind<string, z.ZodType>): readonly ValidationIssue[] => {
  const path = `${atElement(key)}.children`;
  const count = childIDs(element).length;
  if (!kind.acceptsChildren) return count === 0 ? [] : [issue(path, `${kind.type} does not take children`)];
  return count >= 1 ? [] : [issue(path, `${kind.type} needs at least 1 child`)];
};

const zodIssues = (key: string, error: z.ZodError): readonly ValidationIssue[] => error.issues.map(({ path, message }) => issue(joinPath(`${atElement(key)}.props`, zodPath(path)), message));

const knownTypes = (): string =>
  Object.keys(UI_KIND_BY_TYPE)
    .join(', ')
    .replace(/, (\w+)$/, ' or $1');

type ParsedElement = { readonly key: string; readonly element: UIElement; readonly isLayout: boolean; readonly textChars: number };

// Returns the element with its props as the kind's schema parsed them, and the Text markdown it adds.
const parseElement = (key: string, element: UIElement): Result<ParsedElement, readonly ValidationIssue[]> => {
  const kind = kindOf(element.type);
  if (kind === undefined) return err([issue(`${atElement(key)}.type`, `unknown type "${element.type}" (use ${knownTypes()})`)]);
  const parsed = kind.props.safeParse(element.props);
  const children = childrenIssues(key, element, kind);
  if (!parsed.success) return err([...zodIssues(key, parsed.error), ...children]);
  if (children.length > 0) return err(children);
  const mismatch = kind.childrenIssue?.(parsed.data, childIDs(element).length);
  return mismatch !== undefined
    ? err([issue(`${atElement(key)}.children`, mismatch)])
    : ok({ key, element: { ...element, props: parsed.data }, isLayout: kind.countsAsLayout === true, textChars: Array.from(kind.markdownOf(parsed.data)).length });
};

const textIssues = (elements: readonly ParsedElement[]): readonly ValidationIssue[] => {
  const total = elements.reduce((sum, { textChars }) => sum + textChars, 0);
  return total > UI_LIMITS.textCharsPerSpec ? [issue('elements', `at most ${UI_LIMITS.textCharsPerSpec} characters of Text markdown per spec`)] : [];
};

// Only for a spec whose structure and tree checks passed: a cycle would never end.
const depthIssues = (root: string, elements: readonly ParsedElement[]): readonly ValidationIssue[] => {
  const walk = (ids: readonly string[], depth: number): readonly ValidationIssue[] =>
    elements
      .filter(({ key }) => ids.includes(key))
      .flatMap(({ key, element, isLayout }) => {
        const own = isLayout ? depth + 1 : depth;
        return own > layoutDepth ? [issue(atElement(key), `Panel, Tabs and Grid nest at most ${layoutDepth} deep`)] : walk(childIDs(element), own);
      });
  return walk([root], 0);
};

const orIssues = (issues: readonly ValidationIssue[], spec: UISpec): Result<UISpec, readonly ValidationIssue[]> => (issues.length > 0 ? err(issues) : ok(spec));

const checkSpec = (spec: UISpec): Result<UISpec, readonly ValidationIssue[]> => {
  const elements = parseEach(Object.entries(spec.elements), ([key, element]) => parseElement(key, element));
  const issues = [...structureIssues(spec), ...treeIssues(spec), ...(elements.isErr() ? elements.error : [])];
  return elements.match(
    (parsed) =>
      orIssues([...issues, ...textIssues(parsed)], { root: spec.root, elements: Object.fromEntries(parsed.map(({ key, element }) => [key, element])) }).andThen((tree) =>
        orIssues(depthIssues(tree.root, parsed), tree),
      ),
    () => err(issues),
  );
};

const parseShape = (json: unknown): Result<UISpec, readonly ValidationIssue[]> => {
  const shape = uiSpecShapeSchema.safeParse(json);
  return shape.success ? ok(shape.data) : err(shape.error.issues.map(({ path, message }) => issue(zodPath(path), message)));
};

export const parseUISpec = (source: string): Result<UISpec, readonly ValidationIssue[]> =>
  parseJSON(source)
    .mapErr((jsonIssue): readonly ValidationIssue[] => [jsonIssue])
    .andThen(checkSize)
    .andThen(parseShape)
    .andThen(checkSpec);

const prefixIssues = (index: number, issues: readonly ValidationIssue[]): readonly ValidationIssue[] => issues.map(({ path, message }) => issue(joinPath(`body.ui[${index}]`, path), message));

/** A top-level ui fence and the spec it holds, as parseUISpec read it. */
export type CheckedUIFence = { readonly block: UIFenceBlock; readonly spec: UISpec };

const DRAWN_VALUES = new Map(Object.values(KINDS).map(({ type, drawnValues }) => [type, drawnValues]));
const drawnValuesOf = ({ elements }: UISpec): number => Object.values(elements).reduce((sum, { type, props }) => sum + (DRAWN_VALUES.get(type)?.(props) ?? 0), 0);

const checkDrawnValues = (fences: readonly CheckedUIFence[]): Result<readonly CheckedUIFence[], ValidationError> => {
  const total = fences.reduce((sum, { spec }) => sum + drawnValuesOf(spec), 0);
  if (total <= UI_LIMITS.drawnValuesPerPost) return ok(fences);
  return err(
    new ValidationError([
      issue(
        'body.ui',
        `Table, StackedBar, Scatter, Heatmap, Curve, BoxPlot, Interval, Sequence, Diagram and ER draw at most ${UI_LIMITS.drawnValuesPerPost} values per post together, but this post has ${total}`,
      ),
    ]),
  );
};

export const checkUIFences = (markdown: string): Result<readonly CheckedUIFence[], ValidationError> => {
  // One fence past the cap is enough to reject, so a body of many fences is not scanned to the end.
  const blocks = findUIFences(markdown, { limit: UI_LIMITS.fencesPerPost + 1 });
  if (blocks.length > UI_LIMITS.fencesPerPost) {
    return err(new ValidationError([issue('body.ui', `at most ${UI_LIMITS.fencesPerPost} ui fences per post`)]));
  }
  return parseEach(blocks, (block, index) =>
    parseUISpec(block.source)
      .map((spec): CheckedUIFence => ({ block, spec }))
      .mapErr((issues) => prefixIssues(index, issues)),
  )
    .mapErr((issues) => new ValidationError(issues))
    .andThen(checkDrawnValues);
};
