import { validateSpec, type Spec, type SpecIssue } from '@json-render/core';
import { err, ok, Result } from 'neverthrow';
import type { z } from 'zod';

import { ValidationError, type ValidationIssue } from '../errors';
import type { UIKind } from './define-ui-kind';
import { findUIFences } from './fences';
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

// validateSpec only warns about orphans; a spec with an unreachable element is still rejected here.
const isRejected = ({ severity, code }: SpecIssue): boolean => severity === 'error' || code === 'orphaned_element';

const objectProps = (element: UIElement): UIElement => ({
  ...element,
  props: typeof element.props === 'object' && element.props !== null ? element.props : {},
});

// validateSpec throws on a props that is not an object; the kind's schema reports that one.
const structureIssues = (spec: UISpec): readonly ValidationIssue[] =>
  validateSpec({ ...spec, elements: mapValues(spec.elements, objectProps) } as Spec, { checkOrphans: true })
    .issues.filter(isRejected)
    .map(({ code, elementKey, message }) => issue(SPEC_ISSUE_PATH[code](elementKey), message));

const sizeIssues = (spec: UISpec): readonly ValidationIssue[] =>
  Object.keys(spec.elements).length > UI_LIMITS.elementsPerSpec ? [issue('elements', `at most ${UI_LIMITS.elementsPerSpec} elements per spec`)] : [];

// Drops elements with no child left until nothing changes; whatever remains sits on or above a cycle.
const hasCycle = (ids: readonly string[], childrenOf: (id: string) => readonly string[]): boolean => {
  const inner = ids.filter((id) => childrenOf(id).some((child) => ids.includes(child)));
  return inner.length === ids.length ? inner.length > 0 : hasCycle(inner, childrenOf);
};

const cycleIssues = (spec: UISpec): readonly ValidationIssue[] =>
  hasCycle(Object.keys(spec.elements), (id) => spec.elements[id]?.children ?? []) ? [issue('elements', 'elements must not reference each other in a cycle')] : [];

const childrenIssues = (key: string, element: UIElement, kind: UIKind<string, z.ZodType>): readonly ValidationIssue[] => {
  const path = `${atElement(key)}.children`;
  const count = element.children?.length ?? 0;
  if (!kind.acceptsChildren) return count === 0 ? [] : [issue(path, `${kind.type} does not take children`)];
  const max = UI_LIMITS.elementsPerSpec;
  return count >= 1 && count <= max ? [] : [issue(path, `${kind.type} needs 1 to ${max} children`)];
};

const propsIssues = (key: string, element: UIElement, kind: UIKind<string, z.ZodType>): readonly ValidationIssue[] => {
  const parsed = kind.props.safeParse(element.props);
  return parsed.success ? [] : parsed.error.issues.map(({ path, message }) => issue(joinPath(`${atElement(key)}.props`, zodPath(path)), message));
};

const knownTypes = (): string =>
  Object.keys(UI_KIND_BY_TYPE)
    .join(', ')
    .replace(/, (\w+)$/, ' or $1');

const elementIssues = (key: string, element: UIElement): readonly ValidationIssue[] => {
  const kind = kindOf(element.type);
  if (kind === undefined) return [issue(`${atElement(key)}.type`, `unknown type "${element.type}" (use ${knownTypes()})`)];
  return [...propsIssues(key, element, kind), ...childrenIssues(key, element, kind)];
};

const catalogIssues = (spec: UISpec): readonly ValidationIssue[] => Object.entries(spec.elements).flatMap(([key, element]) => elementIssues(key, element));

const checkSpec = (spec: UISpec): Result<UISpec, readonly ValidationIssue[]> => {
  const issues = [...sizeIssues(spec), ...structureIssues(spec), ...cycleIssues(spec), ...catalogIssues(spec)];
  return issues.length === 0 ? ok(spec) : err(issues);
};

const parseShape = (json: unknown): Result<UISpec, readonly ValidationIssue[]> => {
  const shape = uiSpecShapeSchema.safeParse(json);
  return shape.success ? ok(shape.data) : err(shape.error.issues.map(({ path, message }) => issue(zodPath(path), message)));
};

export const parseUISpec = (source: string): Result<UISpec, readonly ValidationIssue[]> =>
  parseJSON(source)
    .mapErr((jsonIssue): readonly ValidationIssue[] => [jsonIssue])
    .andThen(parseShape)
    .andThen(checkSpec);

const prefixIssues = (index: number, issues: readonly ValidationIssue[]): readonly ValidationIssue[] => issues.map(({ path, message }) => issue(joinPath(`body.ui[${index}]`, path), message));

export const checkUIFences = (markdown: string): Result<readonly UISpec[], ValidationError> => {
  const blocks = findUIFences(markdown);
  if (blocks.length > UI_LIMITS.fencesPerPost) {
    return err(new ValidationError([issue('body.ui', `at most ${UI_LIMITS.fencesPerPost} ui fences per post`)]));
  }
  const results = blocks.map(({ source }, index) => parseUISpec(source).mapErr((issues) => prefixIssues(index, issues)));
  return Result.combineWithAllErrors(results).mapErr((failed) => new ValidationError(failed.flat()));
};
