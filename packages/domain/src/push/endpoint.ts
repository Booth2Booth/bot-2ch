// Push services a browser may hand out; any other host would let a subscriber make the Worker fetch it (SSRF).
const EXACT_HOSTS: ReadonlySet<string> = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com']);
const HOST_SUFFIXES: readonly string[] = ['.push.apple.com', '.notify.windows.com'];

const parse = (raw: string): URL | undefined => (URL.canParse(raw) ? new URL(raw) : undefined);

const isAllowedHost = (host: string): boolean => EXACT_HOSTS.has(host) || HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));

export const isAllowedPushEndpoint = (raw: string): boolean => {
  const url = parse(raw);
  if (url === undefined) return false;
  return url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === '' && isAllowedHost(url.hostname);
};
