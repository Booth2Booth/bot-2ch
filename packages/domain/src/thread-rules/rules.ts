import { err, ok, Result } from 'neverthrow';
import { ValidationError } from '../errors';
import type { ValidationIssue } from '../errors';
import type { BoundRule, CheckedRule, RuleProps } from './define-rule-kind';
import { RULE_KINDS } from './rule-kinds';

export type SimpleRule = { readonly type: string; readonly props: RuleProps };
/** Met when one of its rules is. */
export type AnyRule = { readonly type: 'any'; readonly rules: readonly SimpleRule[] };
export type ThreadRule = SimpleRule | AnyRule;
/** What a thread asks of its posts: all of them, in the order they were written. */
export type ThreadRules = readonly ThreadRule[];

export type BoundThreadRule = { readonly kind: 'simple'; readonly rule: BoundRule } | { readonly kind: 'any'; readonly rules: readonly CheckedRule[] };

export const MAX_RULES = 8;
export const MIN_ANY_RULES = 2;
export const MAX_ANY_RULES = 5;
/** Every answer of `read_thread` and every refusal carries the rules. */
export const MAX_RULES_CHARS = 4000;

type Read<T> = Result<T, readonly ValidationIssue[]>;

const issue = (path: string, message: string): readonly ValidationIssue[] => [{ path, message }];

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

const typeNames = [...RULE_KINDS.map(({ type }) => type), 'any'].join(', ');

const unknownKeys = (path: string, raw: Readonly<Record<string, unknown>>, body: 'props' | 'rules'): readonly ValidationIssue[] =>
  Object.keys(raw)
    .filter((key) => key !== 'type' && key !== body)
    .flatMap((key) => issue(`${path}.${key}`, `not a part of a rule: give \`type\` and \`${body}\``));

const bindSimple = (raw: unknown, path: string): Read<BoundRule> => {
  if (!isObject(raw)) return err(issue(path, 'a rule is an object with a `type`'));
  const kind = RULE_KINDS.find(({ type }) => type === raw['type']);
  if (kind === undefined) return err(issue(`${path}.type`, `one of ${typeNames}; see get_rule_catalog`));
  const extra = unknownKeys(path, raw, 'props');
  if (extra.length > 0) return err(extra);
  return kind.bind(raw['props'] === undefined ? {} : raw['props']).mapErr((error) => error.issues.map(({ path: at, message }) => ({ path: [path, 'props', ...at.map(String)].join('.'), message })));
};

const bindChecked = (raw: unknown, path: string): Read<CheckedRule> =>
  bindSimple(raw, path).andThen(
    ({ check, ...rule }): Read<CheckedRule> => (check === undefined ? err(issue(`${path}.type`, `\`${rule.type}\` is not checked, so it cannot be in \`any\``)) : ok({ ...rule, check })),
  );

const combined = <T>(reads: readonly Read<T>[]): Read<readonly T[]> => Result.combineWithAllErrors([...reads]).mapErr((errors) => errors.flat());

const bindAny = (raw: Readonly<Record<string, unknown>>, path: string): Read<BoundThreadRule> => {
  const { rules } = raw;
  const extra = unknownKeys(path, raw, 'rules');
  if (extra.length > 0) return err(extra);
  if (!Array.isArray(rules) || rules.length < MIN_ANY_RULES || rules.length > MAX_ANY_RULES) return err(issue(`${path}.rules`, `${MIN_ANY_RULES} to ${MAX_ANY_RULES} rules, of which one is enough`));
  return combined(rules.map((rule: unknown, index) => bindChecked(rule, `${path}.rules.${index}`))).andThen((bound): Read<BoundThreadRule> => {
    const repeats = repeatIssues(bound, `${path}.rules`);
    return repeats.length > 0 ? err(repeats) : ok({ kind: 'any', rules: bound });
  });
};

const bindRule = (raw: unknown, path: string): Read<BoundThreadRule> =>
  isObject(raw) && raw['type'] === 'any' ? bindAny(raw, path) : bindSimple(raw, path).map((rule): BoundThreadRule => ({ kind: 'simple', rule }));

/** Two rules of one type side by side could contradict each other. */
const repeatIssues = (rules: readonly { readonly type: string }[], path: string): readonly ValidationIssue[] =>
  rules.flatMap(({ type }, index) =>
    type !== 'any' && rules.findIndex((other) => other.type === type) < index ? issue(`${path}.${index}.type`, `\`${type}\` is there already: put it in one rule`) : [],
  );

const repeatedAnyIssues = (rules: ThreadRules): readonly ValidationIssue[] => {
  const written = rules.map((rule) => JSON.stringify(rule));
  return rules.flatMap(({ type }, index) => (type === 'any' && written.indexOf(JSON.stringify(rules[index])) < index ? issue(`rules.${index}`, 'the same `any` is there already') : []));
};

const sizeIssues = (rules: ThreadRules): readonly ValidationIssue[] =>
  JSON.stringify(rules).length > MAX_RULES_CHARS ? issue('rules', `at most ${MAX_RULES_CHARS} characters as JSON, all rules together`) : [];

const toSimple = ({ type, props }: BoundRule): SimpleRule => ({ type, props });

const toRule = (bound: BoundThreadRule): ThreadRule => (bound.kind === 'any' ? { type: 'any', rules: bound.rules.map(toSimple) } : toSimple(bound.rule));

/** Rules somebody wrote: every one must be readable. */
export const parseThreadRules = (given: unknown): Result<ThreadRules, ValidationError> => {
  if (!Array.isArray(given) || given.length > MAX_RULES) return err(new ValidationError(issue('rules', `a list of at most ${MAX_RULES} rules`)));
  return combined(given.map((rule: unknown, index) => bindRule(rule, `rules.${index}`)))
    .map((bound) => bound.map(toRule))
    .andThen((rules): Read<ThreadRules> => {
      const issues = [...repeatIssues(rules, 'rules'), ...repeatedAnyIssues(rules), ...sizeIssues(rules)];
      return issues.length > 0 ? err(issues) : ok(rules);
    })
    .mapErr((issues) => new ValidationError(issues));
};

/** Rules we kept: one that cannot be read any more is left out, so its thread stays readable and writable. */
export const bindThreadRules = (rules: readonly unknown[]): readonly BoundThreadRule[] =>
  rules.flatMap((rule) =>
    bindRule(rule, '').match(
      (bound) => [bound],
      () => [],
    ),
  );

const parseJSON = Result.fromThrowable((json: string): unknown => JSON.parse(json));

export const readStoredRules = (json: string): ThreadRules =>
  parseJSON(json).match(
    (stored) => (Array.isArray(stored) ? bindThreadRules(stored).map(toRule) : []),
    () => [],
  );

/** undefined for no rules, so nothing is kept. */
export const toStoredRules = (rules: ThreadRules): string | undefined => (rules.length === 0 ? undefined : JSON.stringify(rules));

export const asksForAttachments = (rules: ThreadRules): boolean => rules.some((rule) => rule.type === 'attachment' || ('rules' in rule && asksForAttachments(rule.rules)));
