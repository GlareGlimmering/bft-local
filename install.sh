#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

base=https://raw.githubusercontent.com/GlareGlimmering/bft-local/codex/local-plugin/packages
work=$(mktemp -d)
trap 'rm -f -- "$work/device-egress_0.1.0-10_all.ipk" "$work/luci-app-device-egress_0.1.0-23_all.ipk"; rmdir "$work"' EXIT
cd "$work"
download() {
    for delay in 1 2 4; do
        wget -T 20 -O "$1" "$base/$1" && return 0
        sleep "$delay"
    done
    echo "Could not download $1. Re-run the installer to retry." >&2
    return 1
}

download device-egress_0.1.0-10_all.ipk
download luci-app-device-egress_0.1.0-23_all.ipk
sha256sum -c <<'SUMS'
8869543833007b0663483345b9a3d07176be8e6f58e0371689c022386e46395d  device-egress_0.1.0-10_all.ipk
14632f08d1eab205680d5f108415673ca8b9bf033fc0f88657f762b78efa3389  luci-app-device-egress_0.1.0-23_all.ipk
SUMS
opkg update
opkg install ./device-egress_0.1.0-10_all.ipk ./luci-app-device-egress_0.1.0-23_all.ipk
fw4 check
fw4 reload
/etc/init.d/device-egress enable
echo "BFT Local installed. Open Services > Device Egress in LuCI."
echo "Before applying a device binding, disable software and hardware flow offloading."
