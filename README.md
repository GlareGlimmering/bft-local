# BFT Exit for ImmortalWrt

![BFT Exit for ImmortalWrt](docs/bft.svg)

BFT Exit for ImmortalWrt is the ImmortalWrt component of Better Fingerprint Transmission. It assigns selected LAN devices to WireGuard experiment routes so their traffic can be compared with a direct baseline at controlled observation points.

BFT Local runs on the lab router and selects which devices take the experimental route. The BFT relay carries their traffic and BFT Exit manages the receiving endpoint.

## Features

- Discover LAN devices in LuCI and bind them to an egress by IPv4 address and MAC address. Devices can share a WireGuard interface or use separate interfaces.
- Block external traffic from a bound device when its assigned egress is unavailable. Unbound devices keep their existing routing. The dedicated route currently supports IPv4.
- Display and copy the local WireGuard public key, check the latest handshake, and edit the BFT Exit public key, IPv4 address, and UDP port.
- Manage HTTPS subscriptions independently of other routing add-ons. Update them manually or on a schedule, edit HY2 nodes, and select a relay.

## Installation

See the [v1.0.1-rc.2 release](https://github.com/GlareGlimmering/bft-local/releases/tag/v1.0.1-rc.2) for the current installation bundle.

Download the [installation bundle](packages/bftexit-install-1.0.1-rc.2.tar.gz) on a computer and copy it to `/tmp/` on the router via SCP. Run the following as root on an ImmortalWrt router with `opkg`. The bundle verifies and installs all three BFT packages. The router uses its firmware package feeds for system dependencies.

```sh
work=$(mktemp -d) &&
tar -xzf /tmp/bftexit-install-1.0.1-rc.2.tar.gz -C "$work" &&
sh "$work/install.sh"
```

### Build from source

After installation, search for `bftexit` under **System → Software → Installed**. The experimental packages are distributed by the installer.

This release contains `device-egress 0.1.0-11`, `luci-app-device-egress 1.0.1-0.1`, and `bftexit 1.0.1-0.1`.

Copy the two package directories into `package/` in the ImmortalWrt SDK for your firmware. Select both packages and build them:

```sh
make menuconfig
make package/device-egress/compile package/luci-app-device-egress/compile V=s
```

Copy both packages to the router and install them as root from the same directory:

```sh
opkg install ./device-egress_0.1.0-11_all.ipk ./luci-app-device-egress_1.0.1-0.1_all.ipk ./bftexit_1.0.1-0.1_all.ipk
```

## Setup

If WireGuard was just installed and LuCI asks for a reboot, restart the router once to let netifd load the protocol. The views follow the LuCI language setting. English is the fallback and Simplified Chinese is available.

1. In **Services → BFT Exit**, initialize the local WireGuard key and copy the public key. Reserve a DHCP address for the test device and disable software and hardware flow offloading.
2. Register that public key and the test device's source IPv4 `/32` in BFT Exit. Open the peer editor to find the assigned tunnel IPv4.
3. Under **Subscriptions**, add and refresh your subscription. On the **Nodes** tab, choose **Set up WireGuard tunnel** on the desired node. Enter the BFT Exit public key, address and UDP port, plus the assigned tunnel IPv4. The setup writes separate persistent WireGuard and UDP forwarding settings. Existing manually configured interfaces can use the [backend guide](device-egress/README.md).
4. Add and apply a device binding. Check for a successful handshake and open a new connection from the test device.

See the [LuCI guide](luci-app-device-egress/README.md) for more detail.

### Experimental IPv4 GeoIP split

Bind a test device to WireGuard first. This RC supports HomeProxy custom routing with IPv4 TUN on `singtun0` and a local `/etc/homeproxy/geoip.srs` consisting of plain CIDR rules. Run `device-egress split-geoip CLIENT_IPV4 on` on the router to hand matching TCP and UDP flows to HomeProxy. New flows to other addresses and DNS traffic to port 53 keep the WireGuard route. HomeProxy applies its own rules to the traffic it receives.

Use new connections to compare a listed destination and an unlisted destination. Each flow keeps its selected path and stops if that path becomes unavailable. Re-run the command to import a new snapshot of the GeoIP file. Run `device-egress split-geoip CLIENT_IPV4 off` to return the device to strict WireGuard routing. Other bindings keep their configured mode.

This experiment covers IPv4 GeoIP. DNS rules and GeoSite classification for BFT Local are planned for a later iteration.

## Uninstall

Run `bftexit uninstall` as root on the router and type `UNINSTALL`. The command removes the BFT Exit packages and clears device bindings. Saved keys and subscriptions are kept for reinstall.

## Intended use

BFT Exit for ImmortalWrt is for learning and authorized network experiments only. Follow applicable local laws and use it only on devices and networks you own or have permission to test.
