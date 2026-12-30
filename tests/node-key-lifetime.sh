#!/bin/sh
set -e
# Run on ImmortalWrt from a staging directory with the RPC and subscription.uc.
# All node data and keys live only in this temporary fixture.
cd "$(dirname "$0")"
if [ -d ../luci-app-device-egress/files ]; then cd ../luci-app-device-egress/files; fi
umask 077
t=$(mktemp -d /tmp/keytest.XXXXXX)
trap 'rm -rf "$t"' EXIT
sed -e '/^# Keep read-only diagnostics/,$d' -e "s|/etc/device-egress|$t|g" -e "s|/usr/libexec/device-egress-subscription.uc|$PWD/subscription.uc|" device-egress-rpc > "$t/lib"
. "$t/lib"
mkdir "$subscriptions"
id=$(cat /proc/sys/kernel/random/uuid)
revision=$(cat /proc/sys/kernel/random/uuid)
file=$subscriptions/$id.json
echo '{"name":"test","nodes":[]}' > "$t/empty"
echo 'hy2://fake@test.example:443/#one' > "$t/feed"
echo 'hy2://test@demo.example:443/#two' >> "$t/feed"
ucode subscription.uc refresh "$t/empty" "$t/feed" "$revision" > "$file"
index=0
pending_identity
claim_key
a=$(wg pubkey < "$pending")
remember_identity
test -f "$bound"
index=1
pending_identity
claim_key
b=$(wg pubkey < "$pending")
test "$a" != "$b"
remember_identity
index=0
pending_identity
claim_key
test "$a" = "$(wg pubkey < "$pending")"
echo 'A-B-A ok'
wg genkey > "$t/rotate"
save_identity "$t/rotate" "$bound"
a=$(wg pubkey < "$t/rotate")
pending_identity
test "$a" = "$(wg pubkey < "$pending")"
echo 'rotation ok'
revision=$(cat /proc/sys/kernel/random/uuid)
sed '1!G;h;$!d' "$t/feed" > "$t/reverse"
ucode subscription.uc refresh "$file" "$t/reverse" "$revision" > "$t/new"
mv "$t/new" "$file"
index=1
pending_identity
test "$a" = "$(wg pubkey < "$pending")"
index=0
pending_identity
test "$b" = "$(wg pubkey < "$pending")"
echo 'reorder ok'
printf '{"name":"test","url":"hy2://fake@test.example:443/#one"}' > "$t/req"
ucode subscription.uc add-node "$t/req" "$revision" > "$file"
pending_identity
claim_key
k=$(wg pubkey < "$pending")
remember_identity
printf '{"revision":"%s","index":"0","url":"hy2://replace@demo.example:443/#two"}' "$revision" > "$t/req"
revision=$(cat /proc/sys/kernel/random/uuid)
ucode subscription.uc edit-node "$file" "$t/req" "$revision" > "$t/new"
mv "$t/new" "$file"
pending_identity
test "$k" = "$(wg pubkey < "$pending")"
echo 'manual overwrite ok'
