import { readfile } from 'fs';

const config = json(readfile(ARGV[0]));
const inbound = config?.inbounds?.[0];
const outbound = config?.outbounds?.[0];
if (length(config?.outbounds) != 1 || outbound?.type != 'hysteria2' ||
    outbound?.tls?.enabled != true || outbound.tls.insecure || !outbound.tag ||
    config?.route?.final != outbound.tag || outbound.detour || length(config.route.rules))
    die('Expected a single TLS-verified HY2 outbound without alternate routes');

if (length(config?.inbounds) != 1 || inbound?.type != 'direct' ||
    inbound?.listen != '127.0.0.1' || type(inbound.listen_port) != 'int' ||
    type(inbound.override_address) != 'string' || type(inbound.override_port) != 'int')
    die('Expected a single loopback UDP forwarding input');

if (ARGV[1] == '--bind') {
    if (ARGV[2]) {
        delete config.route.auto_detect_interface;
        config.route.default_interface = ARGV[2];
    } else {
        delete config.route.default_interface;
        config.route.auto_detect_interface = true;
    }
    printf('%J\n', config);
} else if (length(ARGV) == 1) {
    printf('%d %s %d\n', inbound.listen_port, inbound.override_address, inbound.override_port);
} else {
    inbound.override_address = ARGV[1];
    inbound.override_port = int(ARGV[2]);
    printf('%J\n', config);
}
