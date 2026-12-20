#!/bin/sh
# Read-only regression check after either service startup order or fw4 reload.
set -eu
. /usr/share/device-egress/lan.sh
device-egress diagnose
[ "$(device-egress hp-status)" = ready ]
rows=$(device-egress bindings --with-mode)
printf '%s\n' "$rows" | grep -q ' hp$'
while read -r client mac dns dev table mode; do
    [ "$mode" = hp ] || continue
    for mark in 0 0x66; do
        path=$(ip -4 route get 192.0.2.1 from "$client" iif "$(saved_lan "$client" /etc/nftables.d/86-device-egress-shared.nft)" mark "$mark")
        case "$mark" in
            0) expected="dev $dev table $table" ;;
            *) expected="dev singtun0 table 100" ;;
        esac
        case " $path " in
            *" $expected "*) printf '%s %s %s\n' "$client" "$mark" "$expected" ;;
            *) echo "Unexpected route for $client mark $mark: $path" >&2; exit 1 ;;
        esac
    done
done <<EOF
$rows
EOF
