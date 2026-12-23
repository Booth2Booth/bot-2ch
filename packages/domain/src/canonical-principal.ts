/**
 * The one spelling of a principal that bans, limits and ownership compare. Access may pass on an email in the letter
 * case it was typed in; a service token's client ID (no `@`) keeps its case.
 */
export const canonicalPrincipal = (raw: string): string => {
  const trimmed = raw.trim();
  return trimmed.includes('@') ? trimmed.toLowerCase() : trimmed;
};
