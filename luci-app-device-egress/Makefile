include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-device-egress
PKG_VERSION:=0.1.0
PKG_RELEASE:=14

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-device-egress
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Device egress management
  DEPENDS:=+device-egress +luci-base +rpcd +jshn +ucode +ucode-mod-fs +curl +ca-bundle
  EXTRA_DEPENDS:=device-egress (>= 0.1.0-8)
  PKGARCH:=all
endef

define Build/Compile
endef

define Package/luci-app-device-egress/install
	$(INSTALL_DIR) $(1)/usr/libexec/rpcd $(1)/usr/share/rpcd/acl.d $(1)/usr/share/luci/menu.d
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/device-egress
	$(INSTALL_BIN) ./files/device-egress-rpc $(1)/usr/libexec/rpcd/luci.device-egress
	$(INSTALL_DATA) ./files/relay-config.uc $(1)/usr/libexec/device-egress-relay.uc
	$(INSTALL_DATA) ./files/subscription.uc $(1)/usr/libexec/device-egress-subscription.uc
	$(INSTALL_DATA) ./files/acl.json $(1)/usr/share/rpcd/acl.d/luci-app-device-egress.json
	$(INSTALL_DATA) ./files/menu.json $(1)/usr/share/luci/menu.d/luci-app-device-egress.json
	$(INSTALL_DATA) ./files/overview.js $(1)/www/luci-static/resources/view/device-egress/overview-v14.js
	$(INSTALL_DATA) ./files/subscriptions.js $(1)/www/luci-static/resources/view/device-egress/subscriptions-v14.js
	$(INSTALL_DATA) ./files/editor.css $(1)/www/luci-static/resources/view/device-egress/editor-v14.css
	$(INSTALL_DATA) ./files/logo.svg ./files/favicon.svg $(1)/www/luci-static/resources/view/device-egress/
endef

define Package/luci-app-device-egress/postinst
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] || exit 0
rm -f /tmp/luci-indexcache.*
/etc/init.d/rpcd reload
endef

define Package/luci-app-device-egress/postrm
#!/bin/sh
[ -z "$${IPKG_INSTROOT:-}" ] && [ "$${1:-}" = remove ] || exit 0
rm -f /tmp/luci-indexcache.*
/etc/init.d/rpcd reload
endef

$(eval $(call BuildPackage,luci-app-device-egress))
