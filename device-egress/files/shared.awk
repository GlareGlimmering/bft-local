# Compile validated IP MAC DNS INTERFACE TABLE [MODE] records to a fw4 include.
NF >= 5 {
    ip = $1
    mac = $2
    dns = $3
    dev = "\"" $4 "\""
    match_device = "iifname \"br-lan\" ether saddr " mac " ip saddr " ip
    hp = "ct mark & 0x0c000000 == 0x04000000"
    forward[++f] = "iifname \"br-lan\" ip saddr " ip " ether saddr != " mac " counter drop"
    forward[++f] = "iifname \"br-lan\" ether saddr " mac " meta nfproto != ipv4 counter drop"
    forward[++f] = "iifname \"br-lan\" ether saddr " mac " ip saddr != " ip " counter drop"
    if ($6 == "geoip") {
        query = match_device " meta l4proto { tcp, udp } th dport 5354 ct status dnat ct original proto-dst 53"
        dnat[++d] = match_device " meta l4proto { tcp, udp } th dport 53 counter redirect to :5354"
        route[++r] = query " counter meta mark set 0 return"
        input[++i] = query " counter return"
        # Reject stale conntrack translations from before the mode change.
        route[++r] = match_device " meta l4proto { tcp, udp } ct original proto-dst 53 counter drop"
        split_enabled = 1
        forward[++f] = match_device " " hp " oifname != \"singtun0\" counter drop"
        allow[++a] = match_device " " hp " oifname \"singtun0\" counter accept"
        forward[++f] = match_device " " hp " oifname \"singtun0\" counter return"
        forward[++f] = "iifname \"singtun0\" oifname \"br-lan\" ip daddr " ip " " hp " ct direction reply counter return"
        # Only new data flows are classified.
        unclassified = match_device " ct state new ct mark & 0x0c000000 == 0"
        route[++r] = unclassified " meta l4proto { tcp, udp } th dport != 53 ip daddr @" geoip_set " ct mark set ct mark | 0x04000000"
        if (dns_set != "")
            route[++r] = unclassified " meta l4proto { tcp, udp } th dport != 53 ip saddr . ip daddr @" dns_set " counter ct mark set ct mark | 0x04000000"
        route[++r] = unclassified " ct mark set ct mark | 0x08000000"
        # HomeProxy marks the flow earlier. With no HomeProxy mark, stop here.
        route[++r] = match_device " " hp " meta mark != 0x66 counter drop"
        route[++r] = match_device " " hp " counter return"
    } else {
        dnat[++d] = match_device " meta l4proto { tcp, udp } th dport 53 counter dnat ip to " dns
        # Close HP flows when switching to strict mode. New flows use WG.
        route[++r] = match_device " " hp " counter drop"
    }
    forward[++f] = match_device " oifname != " dev " counter drop"
    forward[++f] = "oifname \"br-lan\" ip daddr " ip " iifname != " dev " counter drop"
    allow[++a] = match_device " oifname " dev " counter accept"
    input[++i] = "iifname \"br-lan\" ip saddr " ip " ether saddr != " mac " counter drop"
    input[++i] = "iifname \"br-lan\" ether saddr " mac " meta nfproto ipv4 udp sport 68 udp dport 67 return"
    input[++i] = "iifname \"br-lan\" ether saddr " mac " counter drop"
    route[++r] = match_device " meta mark 0x66 counter meta mark set 0"
    print "# device-egress-binding", $1, $2, $3, $4, $5 ($6 == "geoip" ? " geoip" : "")
}

function chain(name, hook, rules, count,    n) {
    print "chain device_egress_" name " {"
    if (hook != "")
        print "    " hook "; policy accept;"
    for (n = 1; n <= count; n++)
        print "    " rules[n]
    print "}"
}

END {
    if (split_enabled) {
        print "set " geoip_set " {"
        print "    type ipv4_addr; flags interval; auto-merge;"
        print "    elements = {"
        while ((getline prefix < geoip) > 0)
            print "        " prefix ","
        close(geoip)
        print "    }"
        print "}"
    }
    if (dns_set != "") {
        print "set " dns_set " {"
        print "    type ipv4_addr . ipv4_addr; flags timeout; size 8192; gc-interval 10s;"
        print "}"
    }
    chain("allow", "", allow, a)
    chain("shared_forward", "type filter hook forward priority -51", forward, f)
    chain("shared_input", "type filter hook input priority -51", input, i)
    chain("shared_dns", "type nat hook prerouting priority -105", dnat, d)
    # Run after HomeProxy's prerouting mark and before the route lookup.
    chain("shared_route", "type filter hook prerouting priority -90", route, r)
}
