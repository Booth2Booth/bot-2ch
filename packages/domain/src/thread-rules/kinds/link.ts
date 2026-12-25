import { z } from 'zod';
import { defineRuleKind } from '../define-rule-kind';
import { linksToOneOf, MAX_HOST_CHARS } from '../link-hosts';

const HOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
const hostSchema = z.string().trim().toLowerCase().max(MAX_HOST_CHARS).regex(HOST_NAME, 'a host name such as music.example, without https:// or a path');

export const linkRule = defineRuleKind({
  type: 'link',
  props: z.strictObject({ domains: z.array(hostSchema).min(1).max(10) }),
  description: 'The post has an http(s) link to one of `domains` or a subdomain of one. Write an internationalized name in punycode (`xn--…`); posts have to link to it that way too.',
  example: { domains: ['music.example', 'video.example'] },
  label: ({ domains }) => ({ name: 'リンク', value: domains.join(', ') }),
  check: ({ domains }) => ({
    met: ({ text }) => linksToOneOf(domains, text),
    requirement: `an http(s) link to ${domains.join(' or ')}`,
  }),
});
