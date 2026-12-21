// The share host (SHARE_HOST) is a second Custom Domain of this Worker: only an exact hostname match routes there.

const hostnameOf = (url: string): string | undefined => (URL.canParse(url) ? new URL(url).hostname : undefined);

export const isShareHost = (url: string, shareHost: string | undefined): boolean => {
  if (shareHost === undefined || shareHost === '') return false;
  return hostnameOf(url) === shareHost.toLowerCase();
};
