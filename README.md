# BFT Local for ImmortalWrt

![BFT Local for ImmortalWrt](docs/bft.svg)

BFT Local for ImmortalWrt is the ImmortalWrt component of Better Fingerprint Transmission. It assigns selected LAN devices to WireGuard experiment routes so their traffic can be compared with a direct baseline at controlled observation points.

BFT Local runs on the lab router and selects which devices take the experimental route. The BFT relay carries their traffic and BFT Exit manages the receiving endpoint.

## Stable v2.3.0

New managed tunnels use MTU 1420. The installer migrates the previous 1380 setting on verified Local profiles when there are no pending network edits. It preserves other MTU values. Firewall4 limits forwarded IPv4 TCP SYN and SYN-ACK advertisements to MSS 1380 on the reserved interfaces wg_egress and wg_egress2 through wg_egress9. Smaller values stay intact. Keep flow offloading disabled.

A previously bound node retains its key across unbinding, subscription reordering and manual URL replacement. Verify legacy keys whose binding history is unknown.

For remote routes, enable Smooth downloads on the corresponding BFT Exit v2.1.0 peer to reproduce the tested queue policy. Local does not install a second shaper or change system socket buffers. Throughput depends on the path and available bandwidth.

LAN discovery now lists devices only on monitored interfaces. Existing bindings on excluded interfaces stay paused. The dashboard reads the installed package version. Bound clients can reach their own LAN gateway for ping, SSH and web management where firewall zone policy permits. The installer retries HTTPS downloads with curl and verifies the bundle checksum before installation.

On first install, BFT Local starts its own WireGuard interface if netifd has not yet registered the protocol. No router restart is required. The profile is saved in UCI for netifd to manage on the next boot.

Editing or overwriting a node now updates the routes that use it. Local checks the replacement configuration, restarts only affected running forwarders and rolls back if a listener fails to start. Confirm connectivity after changing credentials. A running listener alone does not prove the relay accepted the new credentials.

You can prepare and copy a masked Local key before creating a node. The setup dialog lists unbound devices and accepts an HY2 URL or an HTTPS subscription. A failed first download keeps the subscription and key for retry.

Each new route gets its own Local key. Devices on the same route share that key. Upgrades preserve existing keys, including legacy shared keys. Rotate a legacy key only when you can update the corresponding Exit peer.

BFT Local works with [BFT Exit](https://github.com/GlareGlimmering/bft-exit) or an integrated Exit on the relay. Start with one device and keep an unbound management device available during setup.

## Features

- Discover LAN devices in LuCI and bind them to an egress by IPv4 address and MAC address. Devices can share a WireGuard interface or use separate interfaces.
- Block external traffic from a bound device when its assigned egress is unavailable. Unbound devices keep their existing routing. The dedicated route currently supports IPv4.
- Copy the **Local public key**, check the latest handshake, and paste the combined BFT Exit configuration when setting up a new route.
- Manage HTTPS subscriptions independently. Add a HY2 node by URL, edit nodes, and choose an egress per device. Update subscriptions manually or on a schedule.
- Use TUN mode or hand matching traffic to HomeProxy in HP mode using uploaded GeoIP and GeoSite SRS files.

## Access control and router traffic

Disable software and hardware flow offloading before installing. Review the selected LAN interfaces before enabling the optional HomeProxy Kill Switch.

**Router traffic** in **Access control** defaults to System / HomeProxy. For independent router traffic on ImmortalWrt, install the matching `kmod-nft-socket` module and use a firmware with cgroup v2 and procd service groups. Select BFT Local and a regular TLS-verified HY2 node, then save. Keep the Kill Switch enabled to block fallback. Saving tests HTTPS against Cloudflare and restores the previous profile on failure. Select System to remove this policy. Paste a standalone HY2 URL or load an HTTPS subscription and select a node. Updates are previews until you save. System mode keeps the router profile for reuse. Delete it separately in System mode. Device subscriptions and keys are independent.

The router policy covers local IPv4 TCP and UDP applications. Loopback DNS goes to 1.1.1.1 through the selected tunnel. Hostname-based upstreams bootstrap IPv4 over 223.5.5.5. The guard blocks public IPv6 TCP/UDP for managed applications. ICMP, LAN services, replies, and the independent HomeProxy and device transport services remain outside this policy. Reserve routing table 22982, marks 0x220982 and 0x220983, loopback port 41983 and 172.29.252.0/30.

Open **Access control** to select one or more LAN devices. Local defaults to all directly connected IPv4 Ethernet, bridge and VLAN networks, independently of HomeProxy. **Bind interface** selects the uplink for Local to Relay connections. Automatic selection uses the system route. Local excludes the WAN zone, default uplinks, loopback and common tunnel interfaces. Check **Routing rules** for the detected devices. After confirmation, excluding an interface pauses its bindings and hides its devices from discovery. Selecting it again restores the saved routes and routing modes. Excluded devices follow the remaining router policies and may reach the WAN directly. SSH replies from bound devices on TCP port 22 can reach the router for sessions it initiated, subject to its input firewall. Each binding stores its ingress device so it can be removed while the link is down. After moving a device across networks, remove its previous binding and bind it again. Review the Kill Switch scope and reapply it when the LAN topology changes. Existing v2.0.2 bindings retain their original bridge.

## Stable v2.3.0 installation or upgrade

Run `opkg update` to refresh the package index before installing dependencies. The optional router traffic feature also requires `opkg install kmod-nft-socket` and cgroup v2.

A clean installation starts without device bindings. Back up the router configuration and BFT data before upgrading. Existing HP bindings need a running HomeProxy TUN and both rule sets. Keep software and hardware flow offloading disabled. The installer reloads firewall4.

On versions that already include the Local updater, run `bftlocal update v2.3.0`. Starting with v2.2.1, the updater also accepts a version without the leading `v`. For earlier builds, use the installer below.

The [v2.3.0 stable release](https://github.com/GlareGlimmering/bft-local/releases/tag/v2.3.0) provides a bundle for ImmortalWrt with `opkg` and architecture `aarch64_generic`. Run the pinned installer as root on the router to install or upgrade in place.

```sh
installer=$(mktemp) &&
curl -fLsS --retry 3 --connect-timeout 12 --max-time 90 -o "$installer" https://raw.githubusercontent.com/GlareGlimmering/bft-local/v2.3.0/install.sh &&
sh "$installer"
```

For routers that cannot reach GitHub directly, download the [aarch64_generic bundle](https://github.com/GlareGlimmering/bft-local/releases/download/v2.3.0/bftexit-install-v2.3.0-aarch64_generic.tar.gz) on a computer and copy it to `/tmp/` on the router. Then run:

```sh
work=$(mktemp -d) &&
tar -xzf /tmp/bftexit-install-v2.3.0-aarch64_generic.tar.gz -C "$work" &&
sh "$work/install.sh"
```

The bundle includes all three BFT packages. Install any missing system dependencies from your firmware feeds before running it offline. The bundle installs `device-egress 0.1.0-18`, `luci-app-device-egress 2.3.0-1`, and `bftexit 2.3.0-1`. Existing bindings and configuration are reused.

### Build from source

For another architecture, use the ImmortalWrt SDK matching your firmware. Copy `device-egress` and `luci-app-device-egress` into `package/`, enable the SDK's Go package feed, select the packages, and build:

```sh
make menuconfig
make package/device-egress/compile package/luci-app-device-egress/compile V=s
```

Install the three resulting packages together with `opkg install`.

## Setup

In **Local public keys**, copy the next route key to start setup. Paste it into Relay or Exit, then copy an unbound device's IPv4 /32 from the dialog. Enter a name and either an HY2 node URL or an HTTPS subscription. The first successfully initialized tunnel on that subscription takes the reserved key. If the first fetch fails, refresh the saved subscription later. Confirming cancellation replaces only the unused key. Update the peer if you already pasted it. Existing keys can be copied without reopening setup.

1. Reserve a DHCP address for the device. Under **Services → BFT Local → Subscriptions**, refresh an HTTPS subscription or add a HY2 URL on the **Nodes** tab.
2. Open **Add rule**, select a device and click **Copy IP** to copy its IPv4 address with /32. Select a node and copy the Local public key shown for this route. For an existing tunnel, add the address to its existing Exit peer and skip peer creation.
3. In **BFT Exit → BFT**, add a peer using that key, the relay source IPv4 and the device's source IPv4 `/32`. Copy the Local setup from **Setup parameters**. Configure the matching route on Relay and copy its **Local forwarding target**.
4. Return to Local, enter the tunnel DNS resolver and paste the two copied values. Save, check for a recent handshake and open a new connection from the device.

The globe menu switches between English and Simplified Chinese. On a fresh installation, upload both rule sets before enabling HP mode. See the [backend guide](device-egress/README.md) for manually provisioned tunnels.

### HomeProxy Kill Switch

Open **Services → BFT Local → Routing rules**. Saved file sizes, SHA-256 prefixes, the save time and HP binding count are read back from the router. Uploading a pair leaves existing TUN bindings in TUN mode.

An active BFT binding always blocks direct WAN fallback. TUN mode works without HomeProxy. HP mode delegates matching traffic to HomeProxy TUN and keeps other traffic on the assigned BFT tunnel. Without a functioning HP handoff, traffic selected for HP can fail. A stopped tunnel does not authorize fallback.

The optional **HomeProxy Kill Switch** covers unbound devices on the monitored interfaces. Enable it only if HomeProxy TUN covers those interfaces. Otherwise unbound devices there may lose internet connectivity. Directly connected IPv4 LAN destinations are subject to firewall4 zone policies. An upstream private subnet is still an uplink. Bound devices cannot forward IPv6. Check the effective scope after changing VLANs and run `bftlocal doctor`.

Router-originated traffic, HomeProxy DIRECT decisions and periods without firewall rules are outside this guard. Keep a management session available when testing.

### Experimental HomeProxy split

In **Services → BFT Local → Routing rules**, upload a GeoIP SRS file containing IPv4 CIDRs and a GeoSite SRS file containing domain suffixes. Each file can be up to 2 MiB. BFT checks both files before applying them. Bind a test device to WireGuard, then select HP in the binding row or run `device-egress split-geoip CLIENT_IPV4 on` on the router. This mode requires HomeProxy custom routing with IPv4 TUN on `singtun0`. In HP mode, the router sends GeoSite matches to HomeProxy DNS on loopback port 5333. It records matching IPv4 answers for each client before returning them. Other names use the configured resolver through that device’s BFT tunnel. Strict mode keeps all DNS on BFT. This covers IPv4 TCP and UDP port 53 only. Encrypted browser DNS is outside this policy.

New TCP and UDP flows to a matching address are handed to HomeProxy, where the current HomeProxy rules select the outbound. Other flows use WireGuard. The observations are scoped to each device. Client-side encrypted DNS, cached lookups and IPv4 addresses shared by several domains can affect the result. For ordinary matched DNS queries, BFT updates the address set before returning the answer.

Use fresh DNS queries and new connections when comparing paths. Select TUN or use `device-egress split-geoip CLIENT_IPV4 off` to restore strict WireGuard routing for that binding.

### Subscription downloads

By default, subscription downloads use the router's WAN interface. Existing custom download settings are retained. BFT Local verifies HTTPS certificates and keeps the last successful node cache if a refresh fails. Refreshing the cache does not restart existing tunnels.

## Uninstall

Run `bftexit uninstall` as root on the router and type `UNINSTALL`. The command removes the BFT Local packages and clears device bindings. Saved keys and subscriptions are kept for reinstall.

## Maintenance

Use `bftlocal version`, `bftlocal status` and `bftlocal doctor` to check the installation. The legacy `bftexit` alias is retained on the router. If the menu is missing after an upgrade, sign out of LuCI and back in.

Use `bftlocal uninstall --purge` only to delete managed settings, keys and subscriptions. It requires the confirmation `PURGE`.
See the optional [offline recovery helper](tools/recovery/README.md) before a reinstall.

### Two relays to the same Exit

For another device on the same route, reuse the existing node and add the device's source /32 to its Exit peer. For a second relay to the same Exit, choose the second node in Add rule. Local automatically prepares its own key. Copy the new Local public key into a new Exit peer. Use the second relay's source address and the new device's /32. Copy that peer's setup back into Local. Each peer needs a unique tunnel IPv4. The Exit public key and UDP port can stay the same.

If two existing routes share a Local key, rotate only the route being moved. All devices on that route will disconnect until its Exit peer is updated. A prepared key is kept on the router for the selected node until setup succeeds.

## Intended use

For learning and authorized research only. Follow local laws and test only devices and networks you own or have permission to use.
