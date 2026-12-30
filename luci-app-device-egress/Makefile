include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-device-egress
PKG_VERSION:=2.3.0
PKG_RELEASE:=1

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-device-egress
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=BFT Local LuCI interface
  DEPENDS:=+device-egress +luci-base +rpcd +jshn +ucode +ucode-mod-fs +ucode-mod-digest +curl +ca-bundle +sing-box
  EXTRA_DEPENDS:=device-egress (>= 0.1.0-18)
  PKGARCH:=all
endef

define Package/bftexit
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=BFT Local for ImmortalWrt
  DEPENDS:=+luci-app-device-egress
  EXTRA_DEPENDS:=luci-app-device-egress (>= 2.3.0-1)
  PKGARCH:=all
endef

define Package/bftexit/install
	true
endef

define Build/Compile
endef

define Package/luci-app-device-egress/install
	$(INSTALL_DIR) $(1)/usr/share/nftables.d/chain-pre/forward
	$(INSTALL_DATA) ./files/transport.nft $(1)/usr/share/nftables.d/chain-pre/forward/80-bft-local-mss.nft
	$(INSTALL_BIN) ./files/transport-upgrade $(1)/usr/libexec/device-egress-transport-upgrade
	$(INSTALL_DIR) $(1)/usr/libexec/rpcd $(1)/usr/share/rpcd/acl.d $(1)/usr/share/luci/menu.d
	$(INSTALL_DIR) $(1)/etc/init.d $(1)/usr/sbin
	$(INSTALL_BIN) ./files/router-init $(1)/etc/init.d/device-egress-router
	$(INSTALL_BIN) ./files/router-policy $(1)/usr/libexec/device-egress-router
	$(INSTALL_DATA) ./files/router.uc $(1)/usr/libexec/device-egress-router.uc
	$(INSTALL_BIN) ./files/hp-guard $(1)/usr/libexec/device-egress-hp-guard
	$(INSTALL_BIN) ./files/bftexit $(1)/usr/sbin/bftexit
	$(INSTALL_BIN) ./files/bftexit $(1)/usr/sbin/bftlocal
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/device-egress
	$(INSTALL_DATA) ./files/managed-outlet.sh $(1)/usr/libexec/device-egress-managed-outlet
	$(INSTALL_BIN) ./files/relay-init $(1)/usr/libexec/device-egress-relay-init
	$(INSTALL_BIN) ./files/subscriptions-init $(1)/etc/init.d/device-egress-subscriptions
	$(INSTALL_BIN) ./files/device-egress-rpc $(1)/usr/libexec/rpcd/luci.device-egress
	$(INSTALL_DATA) ./files/relay-config.uc $(1)/usr/libexec/device-egress-relay.uc
	$(INSTALL_DATA) ./files/subscription.uc $(1)/usr/libexec/device-egress-subscription.uc
	$(INSTALL_DATA) ./files/acl.json $(1)/usr/share/rpcd/acl.d/luci-app-device-egress.json
	$(INSTALL_DATA) ./files/menu.json $(1)/usr/share/luci/menu.d/luci-app-device-egress.json
	$(INSTALL_DATA) ./files/panel.js $(1)/www/luci-static/resources/view/device-egress/panel-v58.js
	$(INSTALL_DATA) ./files/overview.js $(1)/www/luci-static/resources/view/device-egress/overview-v58.js
	$(INSTALL_DATA) ./files/subscriptions.js $(1)/www/luci-static/resources/view/device-egress/subscriptions-v58.js
	$(INSTALL_DATA) ./files/rulesets.js $(1)/www/luci-static/resources/view/device-egress/rulesets-v58.js
	$(INSTALL_DATA) ./files/access.js $(1)/www/luci-static/resources/view/device-egress/access-v58.js
	$(INSTALL_DATA) ./files/editor.css $(1)/www/luci-static/resources/view/device-egress/editor-v58.css
	$(INSTALL_DATA) ./files/widgets.js $(1)/www/luci-static/resources/view/device-egress/widgets-v58.js
	$(INSTALL_DATA) ./files/logo.svg ./files/favicon.svg $(1)/www/luci-static/resources/view/device-egress/
endef

define Package/luci-app-device-egress/postinst
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] || exit 0
rm -f /tmp/luci-indexcache.*
/usr/libexec/device-egress-transport-upgrade || exit 1
/usr/libexec/rpcd/luci.device-egress migrate-identities || echo "Check node key migration before unbinding."
/etc/init.d/rpcd reload
/usr/sbin/bftlocal doctor || echo "BFT Local needs attention. Run bftlocal doctor after installation."
echo "Open Services > BFT Local. Sign out of LuCI and back in if the menu is missing."
exit 0
endef

define Package/luci-app-device-egress/prerm
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] && [ "$${PKG_UPGRADE:-}" != 1 ] || exit 0
[ ! -f /etc/device-egress/router.json ] || /usr/libexec/device-egress-router disable || exit 1
[ ! -f /etc/nftables.d/90-bft-hp-guard.nft ] || /usr/libexec/device-egress-hp-guard off || exit 1
/etc/init.d/device-egress-subscriptions stop
/etc/init.d/device-egress-subscriptions disable
endef

define Package/luci-app-device-egress/postrm
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] && [ "$${1:-}" = remove ] || exit 0
rm -f /tmp/luci-indexcache.*
/etc/init.d/rpcd reload
endef

$(eval $(call BuildPackage,luci-app-device-egress))
$(eval $(call BuildPackage,bftexit))
