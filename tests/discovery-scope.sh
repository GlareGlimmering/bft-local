#!/bin/sh
# Run on the test router. Exercise the installed RPC with simulated LAN data.
set -e
rpc=/usr/libexec/rpcd/luci.device-egress
. /usr/share/libubox/jshn.sh
. /usr/share/device-egress/lan.sh
work=$(mktemp -d)
trap 'rm -f "$work/discovery" "$work/leases"; rmdir "$work"' EXIT
sed -n '/^active_leases() {/,/^on_shared_lan() {/p' "$rpc" | sed '$d' > "$work/discovery"
sed -n '/^    json_add_array devices$/,/^    json_close_array$/p' "$rpc" >> "$work/discovery"
leases=$work/leases
printf '%s\n' '0 02:00:00:00:00:01 192.168.1.8 first' '0 02:00:00:00:00:02 192.168.2.8 second' '1 02:00:00:00:00:03 192.168.1.9 expired' > "$leases"
lan_devices() { echo eth1.10; }
ip() {
    case "$*" in
        *"get 192.168.1."*) echo "$4 dev eth1.10" ;;
        *"get 192.168.2."*) echo "$4 dev eth1.20" ;;
        *"neigh show dev eth1.10") echo '192.168.1.10 lladdr 02:00:00:00:00:04 REACHABLE' ;;
    esac
}
monitored_lans=$(lan_devices)
json_init
. "$work/discovery"
actual=$(json_dump | jsonfilter -e '@.devices[*].ip')
[ "$actual" = "$(printf '%s\n' 192.168.1.8 192.168.1.10)" ]
echo 'Discovery scope passed'
