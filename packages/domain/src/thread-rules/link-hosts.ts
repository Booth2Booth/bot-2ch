export const MAX_HOST_CHARS = 253;

const AUTHORITY = /(?<=https?:\/\/)[^\s/?#\\<>()[\]\u3000-\u303f\uff00-\uffef]*/gi;

/** What follows the last `@`, up to the port or the punctuation of the sentence around the link. Read no further than a name can be long: a body may be 1 MiB of dashes. */
const toHost = (authority: string): string => {
  const start = authority.lastIndexOf('@') + 1;
  const run = authority
    .slice(start, start + MAX_HOST_CHARS + 1)
    .toLowerCase()
    .replace(/[^a-z0-9._%-].*/, '');
  return run.length > MAX_HOST_CHARS ? '' : run.replace(/(?<![._-])[._-]+$/, '');
};

const linkedHosts = (markdown: string): readonly string[] => Array.from(markdown.matchAll(AUTHORITY), ([authority]) => toHost(authority));

const isWithin =
  (host: string) =>
  (domain: string): boolean =>
    host === domain || host.endsWith(`.${domain}`);

/** An http(s) link to one of the hosts or a subdomain of one, anywhere in the text. */
export const linksToOneOf = (domains: readonly string[], markdown: string): boolean => linkedHosts(markdown).some((host) => domains.some(isWithin(host)));
