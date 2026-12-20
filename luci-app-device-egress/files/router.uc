import { readfile } from 'fs';
if (ARGV[0] == 'config') {
    const s=json(readfile(ARGV[1]));
    const n=s.node || s.nodes[int(s.index)];
    const out = {type:'hysteria2', tag:'ordinary', server:n.server,
        server_port:n.port, password:n.password, tls:{enabled:true, insecure:false,
        server_name:n.sni || n.server}, routing_mark:0x220983};
    if (n.obfs) out.obfs = n.obfs;
    const config = {
        log:{level:'error'},
        inbounds:[
            {type:'tun', interface_name:'tun-bft-host', stack:'gvisor', mtu:1500,
             address:['172.29.252.1/30'], auto_route:false},
            {type:'direct',listen:'127.0.0.1',listen_port:41983,override_address:'1.1.1.1',override_port:53},
            {type:'direct',listen:'::1',listen_port:41983,override_address:'1.1.1.1',override_port:53}
        ],
        outbounds:[out],route:{final:'ordinary',auto_detect_interface:true}
    };
    if (!match(n.server, /^[0-9.]+$/)) {
        config.dns = {servers:[{type:'udp',tag:'bootstrap',server:'223.5.5.5',routing_mark:0x220983}],strategy:'ipv4_only'};
        out.domain_resolver = 'bootstrap';
    }
    print(config);
} else die('Unknown command');
