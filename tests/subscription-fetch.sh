#!/bin/sh
set -eu

# Exercise the production fetch function without reading router configuration.
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -f -- "$work"/curl "$work"/fetch "$work"/args; rmdir "$work"' EXIT
sed -n '/^fetch_subscription() (/,/^)/p' "$here/../luci-app-device-egress/files/device-egress-rpc" > "$work/fetch"
. "$work/fetch"
cat > "$work/curl" <<'CURL'
#!/bin/sh
cat >/dev/null
printf '%s\n' "$@" > "$scratch/args"
printf '%s' "$test_http"
exit "$test_status"
CURL
chmod 755 "$work/curl"
export PATH="$work:$PATH" scratch="$work" test_http=200 test_status=0
url=https://fixture.invalid/sub
mode=direct
wan=eth0
read_update_options() {
    userAgent=v2rayN
    via=0
    proxy=
    if [ "$mode" = proxy ]; then via=1; proxy=socks5h://127.0.0.1:5330; fi
}
ubus() { printf '%s\n' '{}'; }
jsonfilter() { cat >/dev/null; printf '%s\n' "$wan"; }

fetch_subscription
grep -qx 'if!eth0' "$work/args"
! grep -qx -- --insecure "$work/args"
mode=proxy
fetch_subscription
grep -qx 'socks5h://127.0.0.1:5330' "$work/args"
! grep -qx -- --interface "$work/args"

failed_as() {
    if reason=$(fetch_subscription); then echo "Unexpected success"; exit 1; fi
    test "$reason" = "$1"
}
test_status=7
failed_as proxy
mode=direct
test_status=35
failed_as tls
test_status=60
failed_as certificate
test_status=22
test_http=403
failed_as http-403
wan=wg_egress
failed_as wan
echo 'Subscription download routes and error mapping passed.'
