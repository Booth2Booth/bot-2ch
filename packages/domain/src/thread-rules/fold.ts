/** Upper and lower case, and full and half width, read the same. */
export const fold = (text: string): string => text.normalize('NFKC').toLowerCase();
