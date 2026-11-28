import { readfile } from 'fs';

const config = json(readfile(ARGV[0]));
const inbound = config?.inbounds?.[0];
if (length(config?.inbounds) != 1 || inbound?.type != 'direct' ||
    inbound?.listen != '127.0.0.1' || type(inbound.listen_port) != 'int' ||
    type(inbound.override_address) != 'string' || type(inbound.override_port) != 'int')
    die('Expected a single loopback UDP forwarding input');

if (length(ARGV) == 1) {
    printf('%d %s %d\n', inbound.listen_port, inbound.override_address, inbound.override_port);
} else {
    inbound.override_address = ARGV[1];
    inbound.override_port = int(ARGV[2]);
    printf('%J\n', config);
}
