export type Count = 'one' | 'zeroOrOne' | 'oneOrMore' | 'zeroOrMore';

export const COUNT_TEXT: Readonly<Record<Count, string>> = { one: '1', zeroOrOne: '0..1', oneOrMore: '1..*', zeroOrMore: '0..*' };

export const COUNTS: readonly string[] = Object.values(COUNT_TEXT);
