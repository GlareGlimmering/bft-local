#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

url=https://github.com/GlareGlimmering/bft-local/releases/download/v2.0.0/bftexit-install-v2.0.0-aarch64_generic.tar.gz
work=$(mktemp -d)
trap 'rm -f "$work/bftexit-install.tar.gz" "$work/install.sh" "$work/"*.ipk; rmdir "$work"' EXIT
cd "$work"
wget -T 20 -O bftexit-install.tar.gz "$url"
printf '%s  %s\n' '9a38d710bfd9a28e26787d12c9c699ecdf95ea231da5a9df9fac2f95d2e3b926' bftexit-install.tar.gz | sha256sum -c -
tar -xzf bftexit-install.tar.gz
sh ./install.sh
