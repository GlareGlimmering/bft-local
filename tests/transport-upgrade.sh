#!/bin/sh
# ImmortalWrt only. Stage transport.nft and transport-upgrade in a private
# temporary directory alongside this script. No changes to running interfaces.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp transport.nft transport-upgrade "$tmp/"
cd "$tmp"
(echo "table inet bft_check {"; echo "chain forward { type filter hook forward priority 0; policy accept;"; cat transport.nft; echo "}"; echo "}") | nft -c -f -
mkdir conf save
cat >conf/network <<'EOF'
config interface 'wg_egress'
 option mtu '1380'
config interface 'wg_egress2'
 option mtu '1360'
config interface 'wg_egress3'
 option mtu '1380'
EOF
uci() { if [ "$1" = -t ]; then /sbin/uci -c "$tmp/conf" "$@"; return; fi; /sbin/uci -c "$tmp/conf" -t "$tmp/save" "$@"; }
is_managed_outlet() { [ "$1" != wg_egress3 ]; }
lock() { :; }
wg() { return 1; }
ip() { exit 3; }
sed '/^\. \/usr/d' transport-upgrade > migrate
(. ./migrate)
test "$(uci get network.wg_egress.mtu)" = 1420
test "$(uci get network.wg_egress2.mtu)" = 1360
test "$(uci get network.wg_egress3.mtu)" = 1380
(. ./migrate)
uci set network.wg_egress.mtu=1380
(. ./migrate)
test "$(uci get network.wg_egress.mtu)" = 1380
test -n "$(uci changes network)"
echo migration-ok
