import { readfile } from 'fs';

const source = json(readfile(ARGV[0]));
if (type(source?.rules) != 'array')
    die('Missing GeoIP rules');

for (let rule in source.rules) {
    if (type(rule) != 'object' || length(keys(rule)) != 1 || type(rule.ip_cidr) != 'array')
        die('Expected rules containing IPv4 or IPv6 CIDRs only');
    for (let prefix in rule.ip_cidr) {
        if (type(prefix) != 'string' || !match(prefix, /^[0-9a-fA-F.:]+\/[0-9]{1,3}$/))
            die('Invalid GeoIP CIDR');
        if (index(prefix, ':') == -1)
            printf('%s\n', prefix);
    }
}
