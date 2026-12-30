import { glob, readfile } from 'fs';
import { sha256 } from 'digest';

function decode(value) {
    if (index(replace(value, /%[0-9a-fA-F]{2}/g, ''), '%') >= 0)
        die('Invalid URL encoding');
    return replace(value, /%([0-9a-fA-F]{2})/g, (_, hex) => chr(int(hex, 16)));
}

function parseNode(line) {
    const parts = match(line, /^(hy2|hysteria2):\/\/([^@\/?#[:space:]]+)@(\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9.-]+)(:([0-9]+))?\/?(\?([^#[:space:]]*))?(#(.*))?$/);
    if (!parts)
        return null;
    const port = int(parts[5] || '443');
    const password = decode(parts[2]);
    if (port < 1 || port > 65535 || !password || match(password, /[[:cntrl:]]/))
        return null;

    const options = {};
    for (let item in split(parts[7] || '', '&')) {
        if (!item)
            continue;
        const pair = match(item, /^([^=]+)=(.*)$/);
        if (!pair || pair[1] in options)
            return null;
        options[pair[1]] = decode(pair[2]);
    }
    if ((options.insecure && options.insecure != '0' && options.insecure != 'false') ||
        options.pinSHA256 || options.ech || options.mport)
        return null;
    if (options.sni && !match(options.sni, /^[A-Za-z0-9.-]+$/))
        return null;
    if ((options.obfs && options.obfs != 'salamander') ||
        (!!options.obfs != !!options['obfs-password']))
        return null;

    const host = parts[3];
    const server = substr(host, 0, 1) == '[' ? substr(host, 1, length(host) - 2) : host;
    const label = substr(replace(decode(parts[9] || ''), /[[:cntrl:]]/g, ' '), 0, 160);
    const node = { label: trim(label) || (parts[3] + ':' + port), server, port, password };
    if (options.sni)
        node.sni = options.sni;
    if (options.obfs)
        node.obfs = { type: options.obfs, password: options['obfs-password'] };
    return node;
}

function parseSubscription(body) {
    body = trim(replace(body || '', /^\xEF\xBB\xBF/, ''));
    const compact = replace(body, /[[:space:]]/g, '');
    if (compact && match(compact, /^[a-zA-Z0-9+\/_-]+=*$/)) {
        let base64 = replace(replace(compact, /-/g, '+'), /_/g, '/');
        while (length(base64) % 4)
            base64 += '=';
        body = b64dec(base64) || '';
    }

    const nodes = [];
    const seen = {};
    for (let line in split(body, '\n')) {
        let node;
        try { node = parseNode(trim(line)); }
        catch (error) { continue; }
        if (!node)
            continue;
        const key = sprintf('%J', [node.server, node.port, node.password, node.sni, node.obfs]);
        if (!(key in seen)) {
            seen[key] = true;
            push(nodes, node);
        }
        if (length(nodes) >= 100)
            break;
    }
    if (!length(nodes))
        die('No supported Hysteria2 nodes');
    return nodes;
}

function relayOutbound(config) {
    const outbound = config?.outbounds?.[0];
    if (length(config?.outbounds) != 1 || outbound?.type != 'hysteria2' ||
        outbound?.tls?.enabled != true || config?.route?.final != outbound.tag ||
        outbound.server_ports || outbound.detour)
        return null;
    return outbound;
}

function matches(node, outbound) {
    return outbound && outbound.server == node.server && (outbound.server_port || 443) == node.port &&
        outbound.password == node.password && !outbound.tls.insecure &&
        (outbound.tls.server_name || outbound.server) == (node.sni || node.server) &&
        (outbound?.obfs?.type || '') == (node?.obfs?.type || '') &&
        (outbound?.obfs?.password || '') == (node?.obfs?.password || '');
}

function nodeEndpoint(server, port) {
    const host = index(server, ':') >= 0 ? '[' + server + ']' : server;
    return sprintf('%s:%d', host, port);
}

function fingerprint(node) {
    return sha256(sprintf('%J', [node.server, node.port, node.password, node.sni, node.obfs]));
}

// Slots belong to nodes, not to positions in a refreshed feed.
function nodeSlot(node, pos) {
    return node.keySlot || sprintf('%d', pos);
}

function selected(stored, revision, index) {
    if (stored.revision != revision || !match(index || '', /^[0-9]{1,2}$/) || !stored.nodes[int(index)])
        die('Stale subscription or invalid node');
    return stored.nodes[int(index)];
}

function editNode(node, input) {
    const label = trim(input.label || '');
    const server = trim(input.server || '');
    const sni = trim(input.sni || '');
    const port = input.port || '';
    const password = input.password || node.password;
    const obfs = input.obfs || '';
    const obfsPassword = input.obfsPassword || node.obfs?.password;
    if (!label || length(label) > 160 || match(label, /[[:cntrl:]]/) ||
        !match(server, /^([A-Za-z0-9.-]+|[0-9a-fA-F:.]+)$/) ||
        !match(port, /^[0-9]{1,5}$/) || int(port) < 1 || int(port) > 65535 ||
        (sni && !match(sni, /^[A-Za-z0-9.-]+$/)) ||
        !password || length(password) > 1024 || match(password, /[[:cntrl:]]/) ||
        (obfs && (obfs != 'salamander' || !obfsPassword ||
            length(obfsPassword) > 1024 || match(obfsPassword, /[[:cntrl:]]/))))
        die('Invalid HY2 node settings');
    const result = { label, server, port: int(port), password, original: node.original || fingerprint(node) };
    if (sni)
        result.sni = sni;
    if (obfs)
        result.obfs = { type: obfs, password: obfsPassword };
    return result;
}

const active = '/etc/device-egress/router.json';
const standby = '/etc/device-egress/router-saved.json';
const preview = '/tmp/bft-router-preview.json';
function readProfile() {
    const s = readfile(active) || readfile(standby);
    if (!s) return null;
    const old = json(s);
    return old.nodes ? old : {nodes:[old.node],index:'0',manual:true,guard:old.guard};
}
function publicNodes(s) {
    return map(s?.nodes || [], n => ({label:n.label, endpoint:nodeEndpoint(n.server,n.port)}));
}
const command = ARGV[0];
if (command == 'host-url') {
    const url = trim(json(readfile(ARGV[1])).url || '') || readProfile()?.url;
    if (!url || length(url)>4096 || !match(url, /^https:\/\/[^[:space:][:cntrl:]"\\]+$/))
        die('Invalid subscription URL');
    print(url);
} else if (command == 'host-preview') {
    const nodes = filter(parseSubscription(readfile(ARGV[1])), n => index(n.server, ':') < 0);
    if (!length(nodes)) die('No IPv4 nodes');
    print({url:readfile(ARGV[2]),nodes,revision:ARGV[3],manual:false});
} else if (command == 'host-list') {
    const s = json(readfile(ARGV[1]));
    print({result:'ok',revision:s.revision,nodes:publicNodes(s)});
} else if (command == 'host-status') {
    const s = readProfile();
    print({mode:ARGV[1]=='system'?'system':'hy2', state:ARGV[1], nodes:publicNodes(s),
        manual:s?.manual ?? true, label:s?.nodes?.[int(s?.index || '0')]?.label,
        index:s?.index ?? '0', guard:s?.guard ?? '1',revision:s?.revision || ''});
} else if (command == 'host-select') {
    const r = json(readfile(ARGV[1]));
    if (r.mode == 'system' || r.mode == 'delete') exit(0);
    if (r.mode != 'hy2' || !match(r.guard || '', /^[01]$/)) die('Invalid mode');
    let s;
    if (r.source == 'manual' && r.url) {
        const n = length(r.url)<=4096 && parseNode(trim(r.url));
        if (!n) die('Invalid URL');
        s = {manual:true,nodes:[n]};
    } else {
        s = r.source == 'preview' ? json(readfile(preview)) : readProfile();
        if (!s || (r.revision || '') != (s.revision || '') ||
            (!!s.manual != (r.source == 'manual'))) die('Stale input');
    }
    const idx = s.manual ? '0' : r.index;
    if (!match(idx ?? '', /^[0-9]{1,2}$/)) die('Invalid index');
    const n = s.nodes[int(idx)];
    if (!n || !match(n.server, /^[a-zA-Z0-9.-]+$/)) die('Invalid node');
    if (s.manual) {
        const name = trim(r.name || '') || n.label;
        if (length(name)>120 || match(name, /[[:cntrl:]]/)) die('Invalid name');
        n.label=name;
    }
    for (let path in glob('/etc/device-egress/wg-hui*/sing-box.json') || []) {
        const o = json(readfile(path))?.outbounds?.[0];
        if (o && o.server == n.server && o.server_port == n.port && o.password == n.password)
            die('Dedicated route');
    }
    s.guard=r.guard;
    s.index=idx;
    s.revision=ARGV[2];
    print(s);
} else if (command == 'manual') {
    exit(json(readfile(ARGV[1])).manual ? 0 : 1);
} else if (command == 'add-node') {
    const request = json(readfile(ARGV[1]));
    const name = trim(request.name || '');
    const url = trim(request.url || '');
    const node = length(url) <= 4096 && parseNode(url);
    if (!node || !name || length(name) > 120 || match(name, /[[:cntrl:]]/))
        die('Invalid HY2 node');
    node.label = name;
    print({ name, revision: ARGV[2], manual: true, nodes: [node] });
} else if (command == 'configure') {
    const previous = readfile(ARGV[1]);
    const stored = previous ? json(previous) : null;
    const url = readfile(ARGV[4]);
    const nodes = stored?.url == url ? stored.nodes : [];
    print({ name: ARGV[2], revision: ARGV[3], url, nodes,
        updated: stored?.url == url ? stored.updated : null,
        previousCount: stored?.url == url ? stored.previousCount : null });
} else if (command == 'refresh') {
    const stored = json(readfile(ARGV[1]));
    const previous = {};
    for (let pos, old in stored.nodes) {
        const hash = old.original || fingerprint(old);
        if (!previous[hash]) previous[hash] = [];
        push(previous[hash], { old, slot:nodeSlot(old, pos) });
    }
    stored.previousCount = length(stored.nodes);
    stored.updated = time();
    stored.nodes = map(parseSubscription(readfile(ARGV[2])), (node, pos) => {
        const entries = previous[fingerprint(node)];
        const prior = entries && length(entries) ? shift(entries) : null;
        const next = prior?.old?.original ? prior.old : node;
        next.keySlot = prior ? prior.slot : sha256(sprintf('%s:%d', ARGV[3], pos));
        return next;
    });
    stored.revision = ARGV[3];
    print(stored);
} else if (command == 'node-settings') {
    const node = selected(json(readfile(ARGV[1])), ARGV[2], ARGV[3]);
    print({ result: 'ok', label: node.label, server: node.server, port: node.port, sni: node.sni,
        obfs: node.obfs?.type });
} else if (command == 'edit-node') {
    const stored = json(readfile(ARGV[1]));
    const request = json(readfile(ARGV[2]));
    const node = selected(stored, request.revision, request.index);
    if (request.url != null) {
        const url = trim(request.url);
        if (!stored.manual || length(stored.nodes) != 1 || length(url) > 4096 || match(url, /[[:cntrl:]]/))
            die('Invalid manual node replacement');
        const replacement = parseNode(url);
        if (!replacement)
            die('Invalid HY2 URL');
        replacement.label = node.label;
        stored.nodes[0] = replacement;
    } else {
        stored.nodes[int(request.index)] = editNode(node, request);
    }
    if (node.keySlot)
        stored.nodes[int(request.index)].keySlot = node.keySlot;
    if (stored.manual)
        stored.name = stored.nodes[0].label;
    stored.revision = ARGV[3];
    print(stored);
} else if (command == 'url') {
    print(json(readfile(ARGV[1])).url);
} else if (command == 'revision') {
    print(json(readfile(ARGV[1])).revision);
} else if (command == 'check') {
    if (json(readfile(ARGV[1])).revision != ARGV[2])
        exit(1);
} else if (command == 'slot') {
    print(nodeSlot(selected(json(readfile(ARGV[1])), ARGV[2], ARGV[3]), int(ARGV[3])));
} else if (command == 'owners' || command == 'list' || command == 'affected' || command == 'settings') {
    let outbound = null;
    if (command != 'settings') {
        const config = readfile(ARGV[2]);
        try { outbound = config ? relayOutbound(json(config)) : null; }
        catch (error) {}
    }
    const outbounds = {};
    if (outbound)
        outbounds.wg_egress = outbound;
    if (command != 'settings') {
        for (let slot = 2; slot <= 9; slot++) {
            try {
                const data = readfile(sprintf('/etc/device-egress/wg-hui%d/sing-box.json', slot));
                const item = data && relayOutbound(json(data));
                if (item)
                    outbounds['wg_egress' + slot] = item;
            } catch (error) {}
        }
    }
    const subscriptions = [];
    for (let file in glob(ARGV[1] + '/*.json') || []) {
        const id = match(file, /\/([0-9a-f-]{36})\.json$/)?.[1];
        if (!id)
            continue;
        let subscription;
        try { subscription = json(readfile(file)); }
        catch (error) { continue; }
        const entry = { id, updated: subscription.updated, previousCount: subscription.previousCount, count: length(subscription.nodes), name: subscription.name, revision: subscription.revision, manual: !!subscription.manual };
        if (command == 'settings')
            {
                entry.url = subscription.url;
                entry.failed = int(readfile('/tmp/bft-refresh-error-' + id) || '0');
            }
        else
            entry.nodes = map(subscription.nodes, (node, pos) => ({ slot:nodeSlot(node, pos), label: node.label, endpoint: nodeEndpoint(node.server, node.port), active: !!matches(node, outbound), outlets: filter(keys(outbounds), name => matches(node, outbounds[name])) }));
        push(subscriptions, entry);
    }
    if (command == 'owners') {
        const owners = {};
        for (let source in subscriptions)
            for (let node in source.nodes)
                for (let iface in node.outlets) {
                    if (owners[iface] || length(node.outlets) != 1)
                        die('Ambiguous route owner');
                    owners[iface] = source.id + '-' + node.slot;
                }
        for (let iface in keys(owners))
            printf('%s %s\n', iface, owners[iface]);
        exit(0);
    }
    if (command == 'affected') {
        const request = json(readfile(ARGV[3]));
        const source = filter(subscriptions, item => item.id == request.id)[0];
        const current = source?.nodes?.[int(request.index)];
        if (!current || source.revision != request.revision)
            die('Stale node');
        const replacement = selected(json(readfile(ARGV[4])), ARGV[5], request.index);
        for (let name in current.outlets) {
            if (matches(replacement, outbounds[name]))
                continue;
            // Two identical profiles cannot be distinguished by their server or password.
            for (let item in subscriptions)
                for (let other in item.nodes)
                    if (other != current && index(other.outlets, name) >= 0)
                        die('Ambiguous egress');
            printf('%s\n', name);
        }
        exit(0);
    }
    const endpoints = {};
    for (let name in keys(outbounds)) {
        const item = outbounds[name];
        endpoints[name] = nodeEndpoint(item.server, item.server_port || 443);
    }
    print({ subscriptions, endpoints, relay_editable: !!outbound,
        relay_name: outbound ? sprintf('%s:%d', outbound.server, outbound.server_port || 443) : null });
} else if (command == 'apply') {
    const subscription = json(readfile(ARGV[2]));
    const node = selected(subscription, ARGV[3], ARGV[4]);
    const config = json(readfile(ARGV[1]));
    const outbound = relayOutbound(config);
    if (!node || !outbound)
        die('Stale subscription or unsupported relay');
    outbound.server = node.server;
    outbound.server_port = node.port;
    outbound.password = node.password;
    outbound.tls.insecure = false;
    if (node.sni)
        outbound.tls.server_name = node.sni;
    else
        delete outbound.tls.server_name;
    if (node.obfs)
        outbound.obfs = node.obfs;
    else
        delete outbound.obfs;
    printf('%J\n', config);
} else {
    die('Unknown subscription command');
}
