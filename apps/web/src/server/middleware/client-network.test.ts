import { describe, expect, it } from 'vitest';
import { networkOf } from './client-network';

describe('networkOf', () => {
  it.each([
    ['an IPv4 address is its own network', '203.0.113.7', '203.0.113.7'],
    ['a full IPv6 address is its /64', '2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['another address of that /64 is the same network', '2001:db8:1:2:ffff::1', '2001:db8:1:2::/64'],
    ['zeros left out inside the /64 are put back', '2001:db8::1', '2001:db8:0:0::/64'],
    ['zeros left out before the tail count its groups', '2001::2:3:4:5:6:7', '2001:0:2:3::/64'],
    ['an address that starts with ::', '::1', '0:0:0:0::/64'],
    ['an address that ends with ::', '2001:db8:1:2::', '2001:db8:1:2::/64'],
    ['leading zeros and capitals', '2001:0DB8:0001:0002::1', '2001:db8:1:2::/64'],
    ['an IPv4-mapped address stays whole', '::ffff:203.0.113.7', '::ffff:203.0.113.7'],
    ['what is not an address stays as it is', 'unknown', 'unknown'],
  ])('%s', (_name, ip, network) => {
    expect(networkOf(ip)).toBe(network);
  });
});
