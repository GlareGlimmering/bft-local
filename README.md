# BFT Local

![BFT Local](docs/bft.svg)

BFT Local 是 Better Fingerprint Transmission 的 ImmortalWrt 组件，用于把局域网中的指定设备绑定到 WireGuard 实验线路，方便与直连基线做对照。实验结果以受控观测点的实际抓包为准。

## 已实现

- LuCI 中发现局域网设备，按 IPv4 和 MAC 绑定出站。多台设备可以共用出站，也可以分配到不同的 WireGuard 接口。
- 绑定设备的专用出站不可用时，外网流量被阻断。未绑定设备沿用原有路由。专用出站目前面向 IPv4。
- 显示和复制本机 WireGuard 公钥，查看最近握手，并编辑 BFT Exit 的公钥、IPv4 和 UDP 端口。
- 独立管理 HTTPS 订阅，支持手动或定时更新、编辑 HY2 节点及选用中转线路，无需依赖其他路由插件。

## 安装

适用于使用 `opkg` 的 ImmortalWrt。安装 `device-egress` 和 `luci-app-device-egress` 两个匹配固件的软件包。当前分支的后端为 `0.1.0-10`，LuCI 为 `0.1.0-22`。早期预发布包对应旧功能。要使用本页列出的功能，请从当前分支构建。

把仓库里的两个软件包目录复制到与路由器固件匹配的 ImmortalWrt SDK 的 `package/` 下。在 SDK 中选中两个软件包并编译：

```sh
make menuconfig
make package/device-egress/compile package/luci-app-device-egress/compile V=s
```

把生成的两个 `.ipk` 复制到路由器的同一目录，然后用 root 在该目录安装：

```sh
opkg install ./device-egress_0.1.0-10_all.ipk ./luci-app-device-egress_0.1.0-22_all.ipk
```

## 使用

1. 给测试设备保留固定 DHCP 租约，关闭软件和硬件流量分载。按 [后端配置说明](device-egress/README.md) 准备持久化的 WireGuard 专用接口和独立的本机 UDP 转发服务，并配置开机启动。软件包提供绑定和管理功能，隧道和转发服务需要预先配置。
2. 在 BFT Exit 登记本机 WireGuard 公钥及测试设备的源 IPv4 `/32`。核对中转配置与本地配置中的 BFT Exit 地址和 UDP 端口一致。
3. 在 LuCI 打开 **服务 → 设备出口**。如需使用订阅，在「订阅管理」保存并更新订阅，再在「节点」页选用已配置转发服务的节点。
4. 点击「新增规则」，选择设备、出站和隧道内 DNS，保存草稿后点击「应用待保存规则」。核对握手，并从测试设备发起一次新连接。

更多操作见 [LuCI 使用说明](luci-app-device-egress/README.md)。

## 使用范围

本项目仅供学习和授权的网络实验。使用时请遵守所在地适用的法律法规，并仅在有权管理或已获授权的设备和网络上开展测试。
