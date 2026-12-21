import { describe, expect, it } from 'vitest';
import { isShareHost } from './share-host';

const HOST = 'share.example.test';

describe('isShareHost', () => {
  it.each<[string, string, string | undefined, boolean]>([
    ['the share host', `https://${HOST}/s/x`, HOST, true],
    ['the share host in other case', 'https://SHARE.Example.TEST/s/x', HOST, true],
    ['a configured host in other case', `https://${HOST}/`, 'Share.Example.Test', true],
    ['the share host on another port', `https://${HOST}:8443/s/x`, HOST, true],
    ['the share host with userinfo', `https://user:pass@${HOST}/s/x`, HOST, true],
    ['the main host', 'https://bbs.example.test/s/x', HOST, false],
    ['a subdomain of the share host', `https://a.${HOST}/s/x`, HOST, false],
    ['a host ending in the share host', `https://evil${HOST}/s/x`, HOST, false],
    ['a host starting with the share host', `https://${HOST}.evil.test/s/x`, HOST, false],
    ['the share host with a trailing dot', `https://${HOST}./s/x`, HOST, false],
    ['the share host in the path only', `https://bbs.example.test/${HOST}`, HOST, false],
    ['no share host', `https://${HOST}/s/x`, undefined, false],
    ['an empty share host', `https://${HOST}/s/x`, '', false],
    ['a URL that does not parse', 'not a url', HOST, false],
  ])('%s', (_name, url, shareHost, expected) => {
    expect(isShareHost(url, shareHost)).toBe(expected);
  });
});
