import { describe, expect, it } from 'vitest';
import { asksForAttachments, isSameThreadRules, parseThreadRules, readStoredRules, toStoredRules } from './rules';

const TEXT = { type: 'text', props: { text: 'one track per post' } };
const LINK = { type: 'link', props: { domains: ['music.example'] } };
const FILE = { type: 'attachment', props: { kinds: ['file'] } };
const SHORT = { type: 'length', props: { max: 400 } };
const ANY = { type: 'any', rules: [LINK, FILE] };

const issuesOf = (given: unknown) => parseThreadRules(given)._unsafeUnwrapErr().issues;

describe('parseThreadRules', () => {
  it('keeps rules as they were written, tidied up', () => {
    expect(parseThreadRules([TEXT, ANY, SHORT])._unsafeUnwrap()).toEqual([TEXT, ANY, SHORT]);
    expect(parseThreadRules([{ type: 'link', props: { domains: [' Music.EXAMPLE '] } }])._unsafeUnwrap()).toEqual([LINK]);
    expect(parseThreadRules([])._unsafeUnwrap()).toEqual([]);
  });

  it.each([
    ['no list', {}, 'rules', 'a list of at most 8 rules'],
    ['a rule that is no object', ['link'], 'rules.0', 'a rule is an object with a `type`'],
    ['a rule that is a list', [[]], 'rules.0', 'a rule is an object with a `type`'],
    ['a rule that is null', [null], 'rules.0', 'a rule is an object with a `type`'],
    ['an unknown type', [TEXT, { type: 'regex', props: {} }], 'rules.1.type', 'one of text, link, attachment, length, lines, reply, words, fields, any; see get_rule_catalog'],
    ['a key of its own', [{ ...LINK, not: true }], 'rules.0.not', 'not a part of a rule: give `type` and `props`'],
    ['a type twice', [SHORT, LINK, SHORT], 'rules.2.type', '`length` is there already: put it in one rule'],
    ['an any with props', [{ ...ANY, props: {} }], 'rules.0.props', 'not a part of a rule: give `type` and `rules`'],
    ['an any without rules', [{ type: 'any' }], 'rules.0.rules', '2 to 5 rules, of which one is enough'],
    ['an any of one', [{ type: 'any', rules: [LINK] }], 'rules.0.rules', '2 to 5 rules, of which one is enough'],
    ['an any of six', [{ type: 'any', rules: [LINK, FILE, SHORT, LINK, FILE, SHORT] }], 'rules.0.rules', '2 to 5 rules, of which one is enough'],
    ['a text in an any', [{ type: 'any', rules: [LINK, TEXT] }], 'rules.0.rules.1.type', '`text` is not checked, so it cannot be in `any`'],
    ['a type twice in an any', [{ type: 'any', rules: [LINK, LINK] }], 'rules.0.rules.1.type', '`link` is there already: put it in one rule'],
  ])('refuses %s', (_, given, path, message) => {
    expect(issuesOf(given)).toEqual([{ path, message }]);
  });

  it('refuses an any in an any', () => {
    expect(issuesOf([{ type: 'any', rules: [LINK, ANY] }]).map(({ path }) => path)).toEqual(['rules.0.rules.1.type']);
  });

  it('says every place that is wrong at once', () => {
    const paths = issuesOf([{ type: 'length', props: { max: 0 } }, { type: 'any', rules: [{ type: 'link', props: { domains: ['x'] } }, FILE] }, { type: 'reply' }]).map(({ path }) => path);
    expect(paths).toEqual(['rules.0.props.max', 'rules.1.rules.0.props.domains.0', 'rules.2.props']);
  });

  it('takes a type beside an any that has it, and more than one any', () => {
    expect(parseThreadRules([LINK, ANY, ANY]).isOk()).toBe(true);
  });

  it('takes eight rules and any of two to five', () => {
    expect(parseThreadRules(Array.from({ length: 8 }, () => ANY)).isOk()).toBe(true);
    expect(parseThreadRules(Array.from({ length: 9 }, () => ANY)).isOk()).toBe(false);
    const five = [LINK, FILE, SHORT, { type: 'lines', props: { max: 1 } }, { type: 'reply', props: { mode: 'required' } }];
    expect(parseThreadRules([{ type: 'any', rules: five }]).isOk()).toBe(true);
  });
});

describe('stored rules', () => {
  it('come back as they were kept', () => {
    const rules = parseThreadRules([TEXT, ANY])._unsafeUnwrap();
    expect(readStoredRules(toStoredRules(rules) ?? '')).toEqual(rules);
    expect(toStoredRules([])).toBeUndefined();
  });

  it('leave out one that cannot be read any more', () => {
    expect(readStoredRules(JSON.stringify([{ type: 'gone', props: {} }, LINK]))).toEqual([LINK]);
  });

  it('leave out a whole any when one of its rules cannot be read, as the rest would ask for more', () => {
    expect(readStoredRules(JSON.stringify([{ type: 'any', rules: [LINK, FILE, { type: 'gone', props: {} }] }, SHORT]))).toEqual([SHORT]);
  });

  it.each(['', '{', '{}', 'null', '"x"'])('are none in %j', (json) => {
    expect(readStoredRules(json)).toEqual([]);
  });
});

describe('isSameThreadRules', () => {
  it('compares what they ask for, in order', () => {
    const read = (given: unknown) => parseThreadRules(given)._unsafeUnwrap();
    expect(isSameThreadRules(read([{ type: 'length', props: { min: 1, max: 2 } }]), read([{ props: { max: 2, min: 1 }, type: 'length' }]))).toBe(true);
    expect(isSameThreadRules(read([LINK, SHORT]), read([SHORT, LINK]))).toBe(false);
    expect(isSameThreadRules([], [])).toBe(true);
    expect(isSameThreadRules([], read([LINK]))).toBe(false);
  });
});

describe('asksForAttachments', () => {
  it.each([
    [[], false],
    [[LINK, TEXT], false],
    [[LINK, FILE], true],
    [[ANY], true],
    [[{ type: 'any', rules: [LINK, SHORT] }], false],
  ])('%j: %s', (given, asks) => {
    expect(asksForAttachments(parseThreadRules(given)._unsafeUnwrap())).toBe(asks);
  });
});
