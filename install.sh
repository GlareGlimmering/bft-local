#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

url=https://raw.githubusercontent.com/GlareGlimmering/bft-local/codex/local-plugin/packages/bftexit-install-0.1.0-25.tar.gz
work=$(mktemp -d)
trap 'rm -f "$work/bftexit-install.tar.gz" "$work/install.sh" "$work/"*.ipk; rmdir "$work"' EXIT
cd "$work"
wget -T 20 -O bftexit-install.tar.gz "$url"
printf '%s  %s\n' '97ab2a79b72f9d15ae7d3de4fbbc9a1e114fc6a4741e6e481ca9aa5d88b83e23' bftexit-install.tar.gz | sha256sum -c -
tar -xzf bftexit-install.tar.gz
sh ./install.sh
