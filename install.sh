#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

base=https://raw.githubusercontent.com/GlareGlimmering/bft-local/codex/local-plugin/packages
work=$(mktemp -d)
trap 'rm -f -- "$work/device-egress_0.1.0-10_all.ipk" "$work/luci-app-device-egress_0.1.0-22_all.ipk"; rmdir "$work"' EXIT
cd "$work"
wget -O device-egress_0.1.0-10_all.ipk "$base/device-egress_0.1.0-10_all.ipk"
wget -O luci-app-device-egress_0.1.0-22_all.ipk "$base/luci-app-device-egress_0.1.0-22_all.ipk"
sha256sum -c <<'SUMS'
8869543833007b0663483345b9a3d07176be8e6f58e0371689c022386e46395d  device-egress_0.1.0-10_all.ipk
6fdf8311cb9615f35f277bda3389c506214d46213ac0413fc3eaba54e72b2157  luci-app-device-egress_0.1.0-22_all.ipk
SUMS
opkg update
opkg install ./device-egress_0.1.0-10_all.ipk ./luci-app-device-egress_0.1.0-22_all.ipk
fw4 check
fw4 reload
/etc/init.d/device-egress enable
echo "BFT Local installed. Open Services > Device Egress in LuCI."
echo "Before applying a device binding, disable software and hardware flow offloading."
