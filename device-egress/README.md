# ImmortalWrt 专用设备出口

首版按入口接口绑定设备。将实验 SSID 或 VLAN 分配给独立的 `br-wg`，逻辑网络名为 `wg_lan`。其 IPv4 外网出口固定为 `wg_egress`。该包提供路由选择和防回退规则，隧道端点、无线网络和 HY2 客户端由部署者配置。

## 接入

1. 准备专用 WireGuard 接口 `wg_egress` 和对应的 HY2 UDP 转发。WireGuard 对端允许 `0.0.0.0/0`，在 netifd 中关闭该对端的 `route_allowed_ips`，主路由表继续使用原出口。落地机为实验网段配置回程路由和 NAT。
2. 使用 HY2 中转时，由路由器运行独立的本机 UDP 转发，外层连接走物理 WAN。若同时运行 HomeProxy 或 PassWall，请在其接管范围中排除专用实验 LAN。
3. 为实验 LAN 建立独立 firewall4 区域，默认拒绝输入和转发，允许 DHCPv4 输入，并仅配置到专用 WG 区域的转发。DHCP 向客户端下发经 WG 可达的外部 DNS。实验 LAN 的 IPv6 外网转发会被阻断。
4. 在接入设备前关闭软硬件 flow offloading，安装软件包并运行 `fw4 check && fw4 reload`。确认 `nft list chain inet fw4 device_egress_forward` 成功，再执行 `/etc/init.d/device-egress enable` 和 `/etc/init.d/device-egress start`。
5. 用 `device-egress status` 检查优先级 1、路由表 18473 及防火墙计数。使用固定 DHCP 地址但仍处于普通 br-lan 的设备属于普通 HomeProxy 路径。

## 验收与撤回

### 同一 br-lan 上的按设备出口

先固定 DHCP 租约并核对路由器看到的 MAC，再用 `device-egress apply CLIENT_IPV4 CLIENT_MAC DNS_IPV4 [WIREGUARD_INTERFACE]` 添加绑定。默认出口是 `wg_egress`。其他出口使用 `wg_egress2` 到 `wg_egress99`，由 netifd 或管理员事先创建。同一出口可接多台设备，各出口有独立路由表。旧单设备绑定可直接读取，首次新增或移除时转换为新格式。

`apply` 先加载持久化防回退规则，再安装专用路由。接口尚未就绪时返回 3 并保留绑定。netifd 的上线事件会重新应用绑定。手工启动接口后运行 `device-egress enable`。

共享 LAN 模式下，优先级 1 的设备策略只匹配标记为零的 IPv4 流量。必须显式指定 `fwmark 0/0xffffffff`，否则部分 iproute2 版本会省略匹配条件。分流命中时保留 HomeProxy 的 `0x66` 标记，其余流量清除该标记。HomeProxy 的规则可以先于或晚于设备策略，`device-egress hp-status` 会检查分流设备的实际选路。升级后首次启用会迁移原有设备策略。遇到优先级 0 的其他策略或优先级 1 冲突时，启用会报错，已加载的防回退规则继续生效。升级已有绑定时，成功启用新规则后会清理相同设备的旧优先级 18000 规则。

设备绑定和订阅均独立于 HomeProxy。使用共享 LAN 时，在其他透明转发插件中对 BFT 绑定设备设置接管例外，并保持软硬件流量分载关闭。防回退依赖 firewall4 持续加载 BFT 规则。当其他插件更改路由优先级或抢先重定向流量时，绑定设备可能断网。插件安装顺序本身无法保证接管优先级。重载防火墙或其他转发服务后，可以用 `device-egress diagnose` 核对绑定选路。

绑定设备的 TCP/UDP 53 会转向指定的隧道内可达 DNS。路由器本机只接受该设备的 DHCPv4，IPv6 外网转发被阻断。改变 WiFi 随机 MAC 或切换地址前须重新确认身份绑定。发生在 AP 二层网络内部的通信不经过路由器。执行 `device-egress unbind CLIENT_IPV4` 可取消指定设备绑定并恢复普通转发。防火墙加载失败时，命令恢复原绑定文件。

在专用入口上建立连接，停止 HY2、删除专用 WG 接口，再分别测试已有和新连接。用普通 LAN 设备作对照。重载 firewall4、重启 HomeProxy 和整机重启后重复验证。安排启动时序，使专用 LAN 仅在防火墙就绪后对客户端开放。

停用用 `/etc/init.d/device-egress disable` 和 `/etc/init.d/device-egress stop`。专用 LAN 的阻断规则随 firewall4 加载。卸载专用 LAN 模式前先将设备移出专用入口并关闭该入口。通过 `opkg remove device-egress` 卸载时会解除共享 LAN 绑定、停用服务并重载防火墙。流量卸载由管理员配置，解绑或卸载后可按原设置恢复。

## 构建

将本目录放入 ImmortalWrt SDK 的 `package/device-egress`，执行 `make package/device-egress/compile V=s`。插件使用 shell 和 firewall4 的 nftables include。
