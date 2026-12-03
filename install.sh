#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

url=https://raw.githubusercontent.com/GlareGlimmering/bft-local/v1.0.1-rc.1/packages/bftexit-install-1.0.1-0.1.tar.gz
work=$(mktemp -d)
trap 'rm -f "$work/bftexit-install.tar.gz" "$work/install.sh" "$work/"*.ipk; rmdir "$work"' EXIT
cd "$work"
wget -T 20 -O bftexit-install.tar.gz "$url"
printf '%s  %s\n' '156ec4577c70b91a2741cf85eec79cfd6fe25693ddcdceb56d215119e7b6baaa' bftexit-install.tar.gz | sha256sum -c -
tar -xzf bftexit-install.tar.gz
sh ./install.sh
