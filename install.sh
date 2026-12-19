#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

url=https://github.com/GlareGlimmering/bft-local/releases/download/v2.0.1/bftexit-install-v2.0.1-aarch64_generic.tar.gz
work=$(mktemp -d)
trap 'rm -f "$work/bftexit-install.tar.gz" "$work/install.sh" "$work/"*.ipk; rmdir "$work"' EXIT
cd "$work"
wget -T 20 -O bftexit-install.tar.gz "$url"
printf '%s  %s\n' '15343d89d3cc1ec06fed21fd8949d1fcda1d299ee0c7c0bf4ac2912e3ac7a44f' bftexit-install.tar.gz | sha256sum -c -
tar -xzf bftexit-install.tar.gz
sh ./install.sh
