#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }

url=https://github.com/GlareGlimmering/bft-local/releases/download/v2.2.1/bftexit-install-v2.2.1-aarch64_generic.tar.gz
work=$(mktemp -d)
trap 'rm -f "$work/bftexit-install.tar.gz" "$work/install.sh" "$work/"*.ipk; rmdir "$work"' EXIT
cd "$work"
if command -v curl >/dev/null; then
    curl -fLsS --proto '=https' --proto-redir '=https' --connect-timeout 12 \
        --max-time 90 --retry 3 --retry-all-errors --retry-max-time 120 \
        -o bftexit-install.tar.gz "$url" || {
        echo "Could not download the GitHub release bundle. Check access to github.com and release-assets.githubusercontent.com or use the offline bundle." >&2
        exit 1
    }
else
    wget -T 45 -O bftexit-install.tar.gz "$url"
fi
printf '%s  %s\n' 'c42b6909624e148ab17183beb4db6a2580c5659c834eed436a26926b0575086d' bftexit-install.tar.gz | sha256sum -c -
tar -xzf bftexit-install.tar.gz
sh ./install.sh
