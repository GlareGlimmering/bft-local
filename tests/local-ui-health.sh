#!/bin/sh
# Read-only checks on an installed lab router.
set -eu
bftlocal doctor
ubus call luci.device-egress status | jsonfilter -e '@.observed_at' | grep -Eq '^[1-9][0-9]+$'
for f in panel overview subscriptions widgets rulesets; do
    path=/luci-static/resources/view/device-egress/$f-v49.js
    curl -fsS "http://127.0.0.1$path" | cmp - "/www$path"
done
for tool in bftexit bftlocal; do
    printf '\n' | "$tool" uninstall | grep -q 'cancelled'
    printf '\n' | "$tool" uninstall --purge | grep -q 'cancelled'
done
