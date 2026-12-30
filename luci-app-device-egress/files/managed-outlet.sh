#!/bin/sh

# This file is sourced by device-egress-shared while its mutation lock is held.
managed_outlet_paths() {
    managed_iface=$1
    case "$managed_iface" in
        wg_egress) managed_suffix=; managed_service=/etc/init.d/device-egress-hy2-test ;;
        wg_egress[2-9])
            managed_suffix=${managed_iface#wg_egress}
            managed_service=/etc/init.d/device-egress-hy2-$managed_suffix ;;
        *) return 1 ;;
    esac
    managed_config=/etc/device-egress/wg-hui$managed_suffix/sing-box.json
    managed_peer=bft_exit_peer$managed_suffix
    managed_port=$((51874 + ${managed_suffix:-0}))
}

# netifd discovers protocol scripts at daemon startup. On a fresh install
# keep the standard UCI profile for next boot and own only this live link.
bft_wg_backend() {
    local handlers
    handlers=$(ubus call network get_proto_handlers) || return 1
    [ -n "$handlers" ] || return 1
    if printf '%s' "$handlers" | jsonfilter -e '@.wireguard' | grep -q .; then
        echo netifd
    else
        echo native
    fi
}

bft_native_link() {
    [ "$(cat "/sys/class/net/$1/ifalias" 2>/dev/null)" = "bft-local:$1" ] &&
        wg show "$1" public-key >/dev/null 2>&1
}

bft_native_up() (
    managed_outlet_paths "$1" || exit 1
    addr=$(uci -q get "network.$1.addresses") || exit 1
    pub=$(uci -q get "network.$managed_peer.public_key") || exit 1
    [ "${addr#*/}" = 32 ] &&
        [ "$(uci -q get "network.$managed_peer.endpoint_host")" = 127.0.0.1 ] &&
        [ "$(uci -q get "network.$managed_peer.endpoint_port")" = "$managed_port" ] || exit 1
    ip link add dev "$1" type wireguard || exit 1
    dev=$1
    trap 'ip link del dev "$dev" 2>/dev/null || :' EXIT
    trap 'exit 1' INT TERM HUP
    ip link set dev "$dev" alias "bft-local:$dev" &&
        uci -q get "network.$dev.private_key" | wg set "$dev" private-key /dev/stdin \
            peer "$pub" endpoint "127.0.0.1:$managed_port" allowed-ips 0.0.0.0/0 persistent-keepalive 25 &&
        [ "$(wg show "$dev" public-key)" = "$(uci -q get "network.$dev.private_key" | wg pubkey)" ] &&
        ip -4 address add "$addr" dev "$dev" &&
        ip link set dev "$dev" mtu "$(uci -q get "network.$dev.mtu" || echo 1420)" up || exit 1
    trap - EXIT
)

is_managed_outlet() (
    managed_outlet_paths "$1" || exit 1
    # A legacy primary profile may hold the only copy of the shared key.
    if [ "$managed_iface" = wg_egress ]; then
        [ -s /etc/device-egress/wg-hui/private.key ] &&
            [ "$(cat /etc/device-egress/wg-hui/private.key)" = "$(uci -q get network.wg_egress.private_key)" ] ||
            exit 1
    fi
    [ -f "$managed_config" ] && [ ! -L "$managed_config" ] &&
        [ -x "$managed_service" ] && [ ! -L "$managed_service" ] &&
        sed "s|/etc/device-egress/wg-hui/sing-box.json|$managed_config|" /usr/libexec/device-egress-relay-init |
            cmp -s - "$managed_service" &&
        [ "$(uci -q get "network.$managed_iface.proto")" = wireguard ] &&
        [ "$(uci -q get "network.$managed_peer")" = "wireguard_$managed_iface" ] &&
        [ "$(uci -q get "network.$managed_peer.endpoint_host")" = 127.0.0.1 ] &&
        [ "$(uci -q get "network.$managed_peer.endpoint_port")" = "$managed_port" ] &&
        [ "$(uci -q show network | awk -v section="=wireguard_$managed_iface" '$0 ~ section "$" {count++} END {print count+0}')" -eq 1 ] &&
        [ "$(ucode /usr/libexec/device-egress-relay.uc "$managed_config" | awk 'NR == 1 {print $1}')" = "$managed_port" ]
)

stage_managed_outlet() (
    managed_outlet_paths "$1" || exit 1
    backup=$2
    [ -z "$(uci changes network)" ] || exit 1
    umask 077
    mkdir -p "$backup" || exit 1
    # Snapshot only the two sections owned by this egress.
    uci export network | awk -v iface="$managed_iface" -v peer="$managed_peer" '
        /^package / { print; next }
        /^config / {
            name=$3
            gsub(/\047/, "", name)
            keep=(name==iface || name==peer)
        }
        keep { print }
    ' > "$backup/network" || exit 1
    [ "$(awk '/^config /{n++} END{print n+0}' "$backup/network")" -eq 2 ] || exit 1
    cp -p "$managed_service" "$backup/service" &&
        cp -p "$managed_config" "$backup/config" || exit 1
    if "$managed_service" running >/dev/null 2>&1; then touch "$backup/running" || exit 1; fi
    if "$managed_service" enabled >/dev/null 2>&1; then touch "$backup/enabled" || exit 1; fi
    if ip link show dev "$managed_iface" >/dev/null 2>&1; then touch "$backup/interface" || exit 1; fi
    touch "$backup/staged" || exit 1

    "$managed_service" stop >/dev/null 2>&1 &&
        "$managed_service" disable >/dev/null 2>&1 || exit 1
    if bft_native_link "$managed_iface"; then
        touch "$backup/native" && ip link del dev "$managed_iface" || exit 1
    elif [ -f "$backup/interface" ]; then
        ifdown "$managed_iface" >/dev/null 2>&1 || exit 1
    fi
    uci -q delete "network.$managed_peer" &&
        uci -q delete "network.$managed_iface" &&
        uci commit network || exit 1
    [ -f "$backup/native" ] || ubus call network reload >/dev/null || exit 1
    for attempt in 1 2 3 4 5; do
        if ! ip link show dev "$managed_iface" >/dev/null 2>&1; then break; fi
        sleep 1
    done
    ! ip link show dev "$managed_iface" >/dev/null 2>&1 || exit 1
    ! "$managed_service" running >/dev/null 2>&1 || exit 1
    ! netstat -uln | awk -v port=":$managed_port" '$4 ~ (port "$") {found=1} END {exit !found}' || exit 1
    rm -f "$managed_service" "$managed_config"
)

restore_managed_outlet() (
    managed_outlet_paths "$1" || exit 1
    backup=$2
    [ -f "$backup/staged" ] || exit 0
    uci -q revert "network.$managed_iface" || :
    uci -q revert "network.$managed_peer" || :
    cp -p "$backup/service" "$managed_service" &&
        cp -p "$backup/config" "$managed_config" &&
        uci -m import network < "$backup/network" &&
        uci commit network || exit 1
    [ -f "$backup/native" ] || ubus call network reload >/dev/null || exit 1
    if [ -f "$backup/enabled" ]; then "$managed_service" enable || exit 1; fi
    if [ -f "$backup/running" ]; then "$managed_service" start || exit 1; fi
    if [ -f "$backup/native" ]; then
        bft_native_link "$managed_iface" || bft_native_up "$managed_iface" || exit 1
    elif [ -f "$backup/interface" ]; then
        ifup "$managed_iface" >/dev/null || exit 1
    fi
)

discard_managed_outlet_backup() {
    for backup in "$1"/wg_egress*; do
        [ -d "$backup" ] || continue
        rm -f "$backup/network" "$backup/service" "$backup/config" \
            "$backup/native" "$backup/running" "$backup/enabled" "$backup/interface" "$backup/staged"
        rmdir "$backup"
    done
}

restore_managed_outlets() {
    local failed=0 backup
    for backup in "$1"/wg_egress*; do
        [ -d "$backup" ] || continue
        restore_managed_outlet "${backup##*/}" "$backup" || failed=1
    done
    [ "$failed" -eq 0 ]
}
