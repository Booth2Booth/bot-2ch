import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { ThreadRulesNotMetError } from '../errors';
import type { BoundRule, CheckedRule, PostFacts } from './define-rule-kind';
import { bindThreadRules } from './rules';
import type { BoundThreadRule, ThreadRules } from './rules';

/** `rule` is the place of the rule in the rules of the thread, from 0. */
export type RuleViolation = { readonly rule: number; readonly type: string; readonly requirement: string; readonly got?: string };

const anyRequirement = (rules: readonly CheckedRule[]): string => `one of these: ${rules.map(({ check }) => check.requirement).join('; ')}`;

const requirementOf = (bound: BoundThreadRule): readonly string[] => {
  if (bound.kind === 'any') return [anyRequirement(bound.rules)];
  return bound.rule.check === undefined ? [] : [bound.rule.check.requirement];
};

/** What a post needs, one line a rule; a rule nobody checks has none. */
export const requirementsOf = (rules: ThreadRules): readonly string[] => bindThreadRules(rules).flatMap(requirementOf);

const simpleViolation = ({ type, check }: BoundRule, rule: number, post: PostFacts): readonly RuleViolation[] => {
  if (check === undefined || check.met(post)) return [];
  const got = check.got?.(post);
  return [{ rule, type, requirement: check.requirement, ...(got === undefined ? {} : { got }) }];
};

const violationOf = (bound: BoundThreadRule, rule: number, post: PostFacts): readonly RuleViolation[] => {
  if (bound.kind === 'simple') return simpleViolation(bound.rule, rule, post);
  return bound.rules.some(({ check }) => check.met(post)) ? [] : [{ rule, type: 'any', requirement: anyRequirement(bound.rules) }];
};

export const checkThreadRules = (rules: ThreadRules, post: PostFacts): Result<void, ThreadRulesNotMetError> => {
  const violations = bindThreadRules(rules).flatMap((bound, index) => violationOf(bound, index, post));
  return violations.length === 0 ? ok() : err(new ThreadRulesNotMetError(rules, violations));
};
