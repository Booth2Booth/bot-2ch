const IPV6_GROUPS = 8;
const NETWORK_GROUPS = 4;

const groupsOf = (ip: string): readonly string[] => ip.split(':').filter((group) => group !== '');

/** All eight groups, with the zeros `::` left out put back. */
const expand = (ip: string): readonly string[] => {
  const zeros = Array.from({ length: IPV6_GROUPS - groupsOf(ip).length }, () => '0');
  return groupsOf(ip.replace('::', `:${zeros.join(':')}:`));
};

/** What one client holds: an IPv4 address, or an IPv6 /64 (its owner may use any address in it). */
export const networkOf = (ip: string): string => {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const network = expand(ip)
    .slice(0, NETWORK_GROUPS)
    .map((group) => Number.parseInt(group, 16).toString(16));
  return `${network.join(':')}::/64`;
};
