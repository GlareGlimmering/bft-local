# BFT Exit for ImmortalWrt

![BFT Exit for ImmortalWrt](docs/bft.svg)

BFT Exit for ImmortalWrt is the ImmortalWrt component of Better Fingerprint Transmission. It assigns selected LAN devices to WireGuard experiment routes so their traffic can be compared with a direct baseline at controlled observation points.

BFT Local runs on the lab router and selects which devices take the experimental route. The BFT relay carries their traffic and BFT Exit manages the receiving endpoint.

## Features

- Discover LAN devices in LuCI and bind them to an egress by IPv4 address and MAC address. Devices can share a WireGuard interface or use separate interfaces.
- Block external traffic from a bound device when its assigned egress is unavailable. Unbound devices keep their existing routing. The dedicated route currently supports IPv4.
- Copy the **Local public key**, check the latest handshake, and paste the combined BFT Exit configuration when setting up a new route.
- Manage HTTPS subscriptions independently. Add a HY2 node by URL, edit nodes, and choose an egress per device. Update subscriptions manually or on a schedule.
- Use TUN mode or hand matching traffic to HomeProxy in HP mode using uploaded GeoIP and GeoSite SRS files.

## Installation or upgrade

A clean installation starts without device bindings. No legacy bridge is required.

The [v1.0.1-rc.4 prerelease](https://github.com/GlareGlimmering/bft-local/releases/tag/v1.0.1-rc.4) provides a bundle for ImmortalWrt with `opkg` and architecture `aarch64_generic`. Run the pinned installer as root on the router to install or upgrade in place.

```sh
installer=$(mktemp) &&
wget -O "$installer" https://raw.githubusercontent.com/GlareGlimmering/bft-local/v1.0.1-rc.4/install.sh &&
sh "$installer"
```

For routers that cannot reach GitHub directly, download the [aarch64_generic bundle](https://github.com/GlareGlimmering/bft-local/releases/download/v1.0.1-rc.4/bftexit-install-v1.0.1-rc.4-aarch64_generic.tar.gz) on a computer and copy it to `/tmp/` on the router. Then run:

```sh
work=$(mktemp -d) &&
tar -xzf /tmp/bftexit-install-v1.0.1-rc.4-aarch64_generic.tar.gz -C "$work" &&
sh "$work/install.sh"
```

Both paths use the router's firmware package feeds for system dependencies. The bundle installs `device-egress 0.1.0-13`, `luci-app-device-egress 1.0.1-0.4`, and `bftexit 1.0.1-0.4`. Existing bindings and configuration are reused.

### Build from source

For another architecture, use the ImmortalWrt SDK matching your firmware. Copy `device-egress` and `luci-app-device-egress` into `package/`, enable the SDK's Go package feed, select the packages, and build:

```sh
make menuconfig
make package/device-egress/compile package/luci-app-device-egress/compile V=s
```

Install the three resulting packages together with `opkg install`.

## Setup

1. Under **Services → BFT Exit**, copy **Local public key**. Reserve a DHCP address for the test device and disable software and hardware flow offloading.
2. On **BFT Exit → BFT**, add a peer using that public key and the test device's source IPv4 `/32`. Copy the setup value for BFT Local from **Setup parameters**. Configure the matching Relay route and copy its **Local forwarding target**.
3. In **Subscriptions**, refresh an HTTPS subscription or add a HY2 node URL from **Nodes**.
4. Select **Add rule**, choose the device and relay node, then fill in tunnel DNS and paste the two copied values. Apply pending rules, check for a handshake, and open a new connection from the test device.

The globe menu switches between English and Simplified Chinese. On a fresh installation, upload both rule sets before enabling HP mode. See the [backend guide](device-egress/README.md) for manually provisioned tunnels.

### Experimental HomeProxy split

In **Services → BFT Exit → Routing rules**, upload a GeoIP SRS file containing IPv4 CIDRs and a GeoSite SRS file containing domain suffixes. Each file can be up to 2 MiB. BFT checks both files before applying them. Bind a test device to WireGuard, then select HP in the binding row or run `device-egress split-geoip CLIENT_IPV4 on` on the router. This mode requires HomeProxy custom routing with IPv4 TUN on `singtun0`. The DNS observer learns IPv4 addresses from the device's existing UDP DNS answers, up to the DNS TTL or ten minutes. HP mode forwards ordinary port 53 queries to the local HomeProxy DNS inbound on port 5333. HomeProxy resolves those queries using its own DNS rules. TUN mode keeps the device's configured WireGuard DNS path.

New TCP and UDP flows to a matching address are handed to HomeProxy, where the current HomeProxy rules select the outbound. Other flows use WireGuard. The observations are scoped to each device. Client-side encrypted DNS, cached lookups and IPv4 addresses shared by several domains can affect the result. The first connection can also reach the classifier before a fresh DNS observation is recorded.

Use fresh DNS queries and new connections when comparing paths. Select TUN or use `device-egress split-geoip CLIENT_IPV4 off` to restore strict WireGuard routing for that binding.

### Subscription downloads

By default, subscription downloads use the router's WAN interface. Existing custom download settings are retained. BFT Local verifies HTTPS certificates and keeps the last successful node cache if a refresh fails. Refreshing the cache does not restart existing tunnels.

## Uninstall

Run `bftexit uninstall` as root on the router and type `UNINSTALL`. The command removes the BFT Exit packages and clears device bindings. Saved keys and subscriptions are kept for reinstall.

## Intended use

BFT Exit for ImmortalWrt is for learning and authorized network experiments only. Follow applicable local laws and use it only on devices and networks you own or have permission to test.
