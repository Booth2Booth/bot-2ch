/** 1, or 0.5 when `high - low` is past the largest double (a scale over -1.7e308..1.7e308 would divide by Infinity). */
export const spanFactor = (low: number, high: number): number => (Number.isFinite(high - low) ? 1 : 0.5);
