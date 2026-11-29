# BFT Local

![BFT Local](docs/bft.svg)


BFT Local is the ImmortalWrt component of the Better Fingerprint Transmission research testbed. It binds selected local devices to existing WireGuard experiment interfaces and displays peer, handshake, and forwarding state. Use controlled captures to compare experiment paths with a direct baseline.

## Install on ImmortalWrt with opkg

Download both packages and `SHA256SUMS` from the [first prerelease](https://github.com/GlareGlimmering/bft-local/releases/tag/v0.1.0-rc.1). Copy the three files into the same directory on the router, then run as root from that directory.

```sh
sha256sum -c SHA256SUMS &&
    opkg install ./device-egress_0.1.0-8_all.ipk ./luci-app-device-egress_0.1.0-9_all.ipk
```

Open **Services → Device Egress** in LuCI. Prepare the WireGuard interface and its independent local UDP forwarding service before binding a device. The relay target editor appears when the existing `device-egress-hy2-test` service and its single loopback input configuration are present. Run the configured forwarding service independently under procd and enable it at boot. Set the respawn retry limit to zero for continuous retries after a crash. Device bindings and WireGuard interface events do not manage the relay process. The release packages contain program files only. This release was tested on ImmortalWrt with `opkg` and uses the `.ipk` format.

See [backend setup](device-egress/README.md) and [LuCI usage](luci-app-device-egress/README.md).

## Build from source

Copy both package directories into `package/` in the ImmortalWrt SDK that matches your firmware. Select both packages with `make menuconfig`, then run `make package/device-egress/compile package/luci-app-device-egress/compile V=s`.
