#!/bin/sh
# Run on a lab router. All network queries are mocked. nft -c only validates.
set -eu
base=${1:-/usr/share/device-egress}
. "$base/lan.sh"
access_file=/dev/null
[ "$(listen_scope)" = all ]
fw4() { echo eth0; }
ubus() { echo '{}'; }
cat() { echo 1; }
ip() {
    case "$*" in
        *"show default"*) echo "default via 192.0.2.1 dev eth2";;
        *"show table"*) printf '%s\n' '192.0.2.0/24 dev eth2' '192.168.1.0/24 dev eth1.10' '192.168.2.0/24 dev eth1.20' '192.168.3.0/24 dev eth0' '172.19.0.0/30 dev singtun0' '10.1.1.0/24 dev wg_egress';;
        *"get 192.168.2.7") echo "192.168.2.7 dev eth1.20";;
        *) echo "198.51.100.1 via 192.0.2.1 dev eth2";;
    esac
}
selection="eth1.10 eth0"
listen_scope() { echo "$selection"; }
[ "$(lan_devices)" = eth1.10 ]
if lan_for_ip 192.168.2.7 "$(lan_devices)"; then exit 1; fi
selection=all
[ "$(lan_devices)" = "$(printf 'eth1.10\neth1.20')" ]
[ "$(lan_for_ip 192.168.2.7 "$(lan_devices)")" = eth1.20 ]
if lan_for_ip 198.51.100.1 "$(lan_devices)"; then exit 1; fi
selection=missing
[ -z "$(lan_devices)" ]
rows=$(printf '%s\n' '192.168.1.7 02:00:00:00:00:01 1.1.1.1 wg_egress 18473 tun eth1.10' '192.168.2.7 02:00:00:00:00:02 1.1.1.1 wg_egress2 18474 tun eth1.20' | awk -v lan_paths="eth1.10=192.168.1.0/24 eth1.20=192.168.2.0/24" -f "$base/shared.awk")
for nic in eth1.10 eth1.20; do
    echo "$rows" | grep -Fq "iifname \"$nic\""
    echo "$rows" | grep -Fq "oifname \"$nic\""
done
[ "$(echo "$rows" | grep -Fc 'tcp sport 22 ct direction reply ct state established ct status != dnat counter return')" = 2 ]
printf 'table inet bft_check_%s {\n%s\n}\n' "$$" "$rows" | nft -c -f -
[ "$(echo "$rows" | grep -Fc 'fib daddr type local ct status != dnat tcp dport { 22, 80, 443 } counter return')" = 2 ]
[ "$(echo "$rows" | grep -Fc 'fib daddr type local ct status != dnat icmp type echo-request counter return')" = 2 ]
if echo "$rows" | grep 'ip saddr 192.168.1.7 ip daddr 192.168.2.0/24 fib'; then exit 1; fi
echo 'LAN selection and VLAN rule checks passed'

paused=$(printf '%s\n' '192.168.1.7 02:00:00:00:00:01 1.1.1.1 wg_egress 18473 geoip eth1.10 paused' | awk -v lan_paths="eth1.10=192.168.1.0/24 eth1.20=192.168.2.0/24" -f "$base/shared.awk")
echo "$paused" | grep -q '^# device-egress-paused 192.168.1.7 .* geoip$'
if echo "$paused" | grep -Eq 'iifname|oifname|redirect|^set '; then exit 1; fi
echo 'Paused binding retained without active rules'
