import { readfile } from 'fs';

const source = json(readfile(ARGV[0]));
if (type(source?.rules) != 'array')
    die('Missing rules');

if (ARGV[1] == 'geosite') {
    let count = 0;
    for (let rule in source.rules) {
        if (type(rule) != 'object' || length(keys(rule)) != 1 || type(rule.domain_suffix) != 'array')
            die('Expected domain suffix rules');
        for (let suffix in rule.domain_suffix) {
            if (type(suffix) != 'string' || suffix == '')
                die('Invalid domain suffix');
            if (suffix != '.') count++;
        }
    }
    exit(count > 0 ? 0 : 1);
}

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
