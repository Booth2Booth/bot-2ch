import type { RuleLabel } from './define-rule-kind';
import { bindThreadRules } from './rules';
import type { ThreadRules } from './rules';

/** One row of the page: a rule, or the choices of an `any`. */
export type RuleRow = { readonly name: string; readonly values: readonly string[] };

const inOneLine = ({ name, value }: RuleLabel): string => `${name}: ${value}`;

export const ruleRows = (rules: ThreadRules): readonly RuleRow[] =>
  bindThreadRules(rules).map((bound) =>
    bound.kind === 'any' ? { name: 'どれか', values: bound.rules.map(({ label }) => inOneLine(label)) } : { name: bound.rule.label.name, values: [bound.rule.label.value] },
  );
