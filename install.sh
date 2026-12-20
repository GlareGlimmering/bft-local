#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

url=https://github.com/GlareGlimmering/bft-local/releases/download/v2.2.0/bftexit-install-v2.2.0-aarch64_generic.tar.gz
work=$(mktemp -d)
trap 'rm -f "$work/bftexit-install.tar.gz" "$work/install.sh" "$work/"*.ipk; rmdir "$work"' EXIT
cd "$work"
wget -T 20 -O bftexit-install.tar.gz "$url"
printf '%s  %s\n' '01cc5e0637635b6eb905a7b68964772e2586c2a928a760e270157a7a2dda3641' bftexit-install.tar.gz | sha256sum -c -
tar -xzf bftexit-install.tar.gz
sh ./install.sh
