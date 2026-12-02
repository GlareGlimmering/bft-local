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

See the [v1.0.0 release](https://github.com/GlareGlimmering/bft-local/releases/tag/v1.0.0) for the current installation bundle.

Download the [installation bundle](packages/bftexit-install-1.0.0-1.tar.gz) on a computer and copy it to `/tmp/` on the router via SCP. Run the following as root on an ImmortalWrt router with `opkg`. The bundle verifies and installs all three BFT packages. The router uses its firmware package feeds for system dependencies.

```sh
work=$(mktemp -d) &&
tar -xzf /tmp/bftexit-install-1.0.0-1.tar.gz -C "$work" &&
sh "$work/install.sh"
```

### Build from source

After installation, search for `bftexit` under **System → Software → Installed**. The experimental packages are distributed by the installer.

This release contains `device-egress 0.1.0-10`, `luci-app-device-egress 1.0.0-1`, and `bftexit 1.0.0-1`.

Copy the two package directories into `package/` in the ImmortalWrt SDK for your firmware. Select both packages and build them:

```sh
make menuconfig
make package/device-egress/compile package/luci-app-device-egress/compile V=s
```

Copy both packages to the router and install them as root from the same directory:

```sh
opkg install ./device-egress_0.1.0-10_all.ipk ./luci-app-device-egress_1.0.0-1_all.ipk ./bftexit_1.0.0-1_all.ipk
```

## Setup

The menu names below are English translations of the current interface.

1. In LuCI, open **Services → BFT Exit** and select **Initialize WireGuard** to generate the router key. Existing keys are reused. The private key stays at `/etc/device-egress/wg-hui/private.key` on a fresh router. Use that same key when configuring the WireGuard interface. Reserve a DHCP address for the test device and disable software and hardware flow offloading. Follow the [backend setup guide](device-egress/README.md) to configure a persistent WireGuard interface and a separate local UDP forwarding service. Enable both at boot. The packages manage device bindings and require the tunnel and forwarding service to be configured first.
2. Register the local WireGuard public key and the device's source IPv4 `/32` in BFT Exit. Use the same BFT Exit address and UDP port in the local and relay configurations.
3. In LuCI, open **Services → BFT Exit**. To use an HTTPS subscription, add and update it under **Subscriptions**, then select a node for the configured forwarding service.
4. Add a rule with the device, egress, and DNS resolver. Save the draft and apply the pending rules. Check the WireGuard handshake and start a new connection from the test device.

See the [LuCI guide](luci-app-device-egress/README.md) for more detail.

## Uninstall

Run `bftexit uninstall` as root on the router and type `UNINSTALL`. The command removes the BFT Exit packages and clears device bindings. Saved keys and subscriptions are kept for reinstall.

## Roadmap

Use English as the primary interface language and offer Simplified Chinese as a secondary language.

## Intended use

BFT Exit for ImmortalWrt is for learning and authorized network experiments only. Follow applicable local laws and use it only on devices and networks you own or have permission to test.
