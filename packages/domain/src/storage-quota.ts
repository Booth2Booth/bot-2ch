/** Whether a principal storing `usedBytes` may store `requestedBytes` more: a quota filled exactly still fits (design §7.5). */
export const fitsQuota = (usedBytes: number, requestedBytes: number, quotaBytes: number): boolean => usedBytes + requestedBytes <= quotaBytes;
