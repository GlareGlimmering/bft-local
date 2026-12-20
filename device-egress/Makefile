include $(TOPDIR)/rules.mk

PKG_NAME:=device-egress
PKG_RELEASE:=17
PKG_VERSION:=0.1.0

PKG_BUILD_DEPENDS:=golang/host
GO_PKG:=github.com/GlareGlimmering/bft-local/device-egress
GO_PKG_BUILD_PKG:=$(GO_PKG)/dnsobserver
GO_PKG_INSTALL_BIN_PATH:=/usr/libexec

include $(INCLUDE_DIR)/package.mk
include $(TOPDIR)/feeds/packages/lang/golang/golang-package.mk

define Package/device-egress
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Dedicated WireGuard egress for a LAN interface
  DEPENDS:=+firewall4 +wireguard-tools +ip-full +ucode +ucode-mod-fs +sing-box
endef

define Build/Prepare
	$(call Build/Prepare/Default)
	$(CP) ./go.mod ./go.sum ./dnsobserver $(PKG_BUILD_DIR)/
endef

define Package/device-egress/prerm
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] || exit 0
[ "$${PKG_UPGRADE:-}" != 1 ] || exit 0
[ "$${2:-}" = remove ] || exit 0
/usr/sbin/device-egress unbind --all
endef

define Package/device-egress/postrm
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] || exit 0
[ "$${1:-}" = remove ] || exit 0
fw4 check && fw4 reload || exit 1
# Reload flushes rules but can retain empty chains from old includes.
for chain in device_egress_allow device_egress_forward device_egress_input \
    device_egress_shared_forward device_egress_shared_input \
    device_egress_shared_dns device_egress_shared_route; do
    if nft list chain inet fw4 "$$chain" >/dev/null 2>&1; then
        printf 'delete chain inet fw4 %s\n' "$$chain"
    fi
done | nft -f -
nft list table inet fw4 | awk '$$1 == "set" && $$2 ~ /^device_egress_hp_(geoip|dns)_[0-9a-f]+$$/ { print $$2 }' | \
    while read -r name; do
        nft delete set inet fw4 "$$name" || exit 1
    done
endef

define Package/device-egress/install
	$(INSTALL_DIR) $(1)/etc/nftables.d $(1)/etc/init.d $(1)/etc/hotplug.d/iface $(1)/usr/sbin
	$(INSTALL_BIN) ./files/init $(1)/etc/init.d/device-egress
	$(INSTALL_BIN) ./files/dns-init $(1)/etc/init.d/device-egress-dns
	$(INSTALL_DATA) ./files/hotplug $(1)/etc/hotplug.d/iface/95-device-egress
	$(INSTALL_DATA) ./files/85-device-egress.nft $(1)/etc/nftables.d/
	$(INSTALL_BIN) ./files/device-egress $(1)/usr/sbin/
	$(INSTALL_DIR) $(1)/usr/share/device-egress
	$(INSTALL_DATA) ./files/lan.sh ./files/shared.awk ./files/geoip.uc $(1)/usr/share/device-egress/
	$(INSTALL_DIR) $(1)/usr/libexec
	$(INSTALL_BIN) ./files/refresh-lan $(1)/usr/libexec/device-egress-refresh-lan
	$(INSTALL_BIN) ./files/device-egress-shared $(1)/usr/libexec/
	$(call GoPackage/Package/Install/Bin,$(1))
	mv $(1)/usr/libexec/dnsobserver $(1)/usr/libexec/device-egress-dns
	$(INSTALL_DIR) $(1)/usr/share/nftables.d/chain-pre/forward
	$(INSTALL_DATA) ./files/forward.nft $(1)/usr/share/nftables.d/chain-pre/forward/85-device-egress.nft
endef

$(eval $(call BuildPackage,device-egress))
