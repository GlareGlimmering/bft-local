'use strict';
'require view';
'require rpc';
'require dom';
'require ui';

const tr = (english, chinese) => L.env.lang?.toLowerCase().startsWith('zh') ? chinese : english;

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'status', reject: true });
const readNodes = rpc.declare({ object: 'luci.device-egress', method: 'subscriptions', reject: true });
const readSettings = rpc.declare({ object: 'luci.device-egress', method: 'subscriptionSettings', reject: true });
const readOptions = rpc.declare({ object: 'luci.device-egress', method: 'updateOptions', reject: true });
const saveOptions = rpc.declare({
	object: 'luci.device-egress', method: 'saveUpdateOptions', params: ['auto', 'hour', 'via', 'proxy', 'userAgent'], reject: true
});
const readNode = rpc.declare({
	object: 'luci.device-egress', method: 'nodeSettings', params: ['id', 'revision', 'index'], reject: true
});
const saveNode = rpc.declare({
	object: 'luci.device-egress', method: 'editSubscriptionNode',
	params: ['id', 'revision', 'index', 'label', 'server', 'port', 'password', 'sni', 'obfs', 'obfsPassword'], reject: true
});
const saveSource = rpc.declare({
	object: 'luci.device-egress', method: 'saveSubscription', params: ['id', 'revision', 'name', 'url'], reject: true
});
const refreshSource = rpc.declare({
	object: 'luci.device-egress', method: 'refreshSubscription', params: ['id', 'revision'], reject: true
});
const removeSource = rpc.declare({
	object: 'luci.device-egress', method: 'removeSubscription', params: ['id', 'revision'], reject: true
});
const useNode = rpc.declare({
	object: 'luci.device-egress', method: 'useSubscriptionNode', params: ['id', 'revision', 'index'], reject: true
});

const initializeTunnel = rpc.declare({
	object: 'luci.device-egress', method: 'initializeTunnel',
	params: ['id', 'revision', 'index', 'key', 'address', 'port', 'tunnel'], reject: true
});

async function loadPage() {
	const writable = L.hasViewPermission();
	return Promise.all([readStatus(), readNodes(), writable ? readSettings() : null, writable ? readOptions() : null]);
}

function alert(message, level) {
	ui.addNotification(null, E('p', {}, [message]), level);
}

async function requireOK(request) {
	const result = await request;
	if (result.result !== 'ok')
		throw new Error(result.message || tr("Operation failed", "操作失败"));
}

function button(label, action, style, disabled) {
	return E('button', {
		type: 'button', class: 'btn cbi-button ' + (style ? 'cbi-button-' + style : ''),
		click: action, disabled: disabled || null
	}, [label]);
}

return view.extend({
	load: loadPage,

	render: function(page) {
		const body = E('div');
		let draft;
		let busy = false;
		let selectedTab = 'settings';

		const updateView = () => {
			const [status, library, settings, options] = page;
			const sources = settings?.subscriptions || [];
			const groups = library.subscriptions || [];
			const canSwitch = library.relay_editable && status.relay &&
				(status.outlets || []).some(outlet => Number(outlet.relay_listen) === status.relay.listen);
			const settled = async action => {
				if (busy)
					return;
				busy = true;
				body.setAttribute('aria-busy', 'true');
				const controls = [...body.querySelectorAll('button, input')].filter(control => !control.disabled);
				controls.forEach(control => { control.disabled = true; });
				try {
					await action();
					page = await loadPage();
					updateView();
				}
				catch (error) {
					alert(error.message, 'error');
				}
				finally {
					body.removeAttribute('aria-busy');
					controls.forEach(control => { control.disabled = false; });
					busy = false;
				}
			};

			const renderEditor = () => {
				const name = E('input', {
					type: 'text', class: 'cbi-input-text', name: 'subscription-name', value: draft.name,
					maxlength: 120, required: true
				});
				const url = E('input', {
					type: 'url', class: 'cbi-input-text', name: 'subscription-url', value: draft.url,
					maxlength: 4096, placeholder: 'https://', spellcheck: 'false', autocomplete: 'off', required: true
				});
				const save = async event => {
					event.preventDefault();
					const value = url.value.trim();
					if (!name.value.trim() || !value.startsWith('https://')) {
						alert(tr("Enter a subscription name and a valid HTTPS URL.", "请输入订阅名称和有效的 HTTPS 链接。"), 'warning');
						return;
					}
					await settled(async () => {
						await requireOK(saveSource(draft.id, draft.revision, name.value.trim(), value));
						draft = undefined;
						alert(tr("Subscription saved.", "订阅设置已保存。"), 'info');
					});
				};
				return E('form', { submit: save, class: 'bft-subscription-edit' }, [
					E('label', { class: 'bft-field' }, [E('span', {}, [tr("Name", "名称")]), name]),
					E('label', { class: 'bft-field' }, [E('span', {}, [tr("Subscription URL", "订阅链接")]), url]),
					E('div', { class: 'bft-actions' }, [
						button(tr("Cancel", "取消"), () => { draft = undefined; updateView(); }),
						E('button', { type: 'submit', class: 'btn cbi-button cbi-button-save' }, [tr("Save subscription", "保存订阅设置")])
					])
				]);
			};

			const updateSources = async targets => {
				const failures = [];
				for (const source of targets) {
					try {
						await requireOK(refreshSource(source.id, source.revision));
					}
					catch (error) {
						failures.push(source.name + '：' + error.message);
					}
				}
				if (failures.length)
					alert(tr("Subscription update failed: ", "订阅更新失败：") + failures.join('；'), 'error');
				if (targets.length > failures.length)
					alert(tr("Updated ", "已更新 ") + (targets.length - failures.length) + tr(" subscriptions.", " 条订阅。"), 'info');
			};
			const renderSource = source => E('div', { class: 'bft-subscription-row' }, [
				E('strong', { class: 'bft-subscription-name' }, [source.name]),
				...(draft?.id === source.id ? [renderEditor()] : [
					E('div', { class: 'bft-subscription-url' }, [source.url]),
					E('div', { class: 'bft-subscription-controls' }, [
						button(tr("Edit", "编辑"), () => { draft = { ...source }; updateView(); }, null, !!draft),
						button(tr("Refresh", "更新"), () => settled(() => updateSources([source])), null, !!draft),
						button(tr("Delete", "删除"), () => {
							if (window.confirm(tr("Delete this subscription and its cached nodes? The running forwarding configuration will be kept.", "删除此订阅及缓存节点？当前转发配置会保留。")))
								settled(() => requireOK(removeSource(source.id, source.revision)));
						}, 'negative', !!draft)
					])
				])
			]);
			const chooseNode = (source, index) => {
				if (window.confirm(tr("Switching relay nodes briefly interrupts devices on this egress. Continue?", "切换中转节点会重启共享转发，使用该出站的设备会短暂断开。继续？")))
					settled(() => requireOK(useNode(source.id, source.revision, String(index))));
			};
			const optionsForm = () => {
				const auto = E('input', { type: 'checkbox' });
				const via = E('input', { type: 'checkbox' });
				auto.checked = options.auto === '1';
				via.checked = options.via === '1';
				const hour = E('select', { class: 'cbi-input-select' }, Array.from({ length: 24 }, (_, value) =>
					E('option', { value }, [String(value).padStart(2, '0') + ':00'])));
				hour.value = options.hour;
				const proxy = E('input', { type: 'url', class: 'cbi-input-text', value: options.proxy,
					placeholder: 'http://127.0.0.1:8080', spellcheck: 'false' });
				const agent = E('input', { type: 'text', class: 'cbi-input-text', value: options.userAgent,
					maxlength: 256, placeholder: 'v2rayN', spellcheck: 'false' });
				const hourField = E('label', { class: 'bft-field', hidden: auto.checked ? null : '' }, [
					E('span', {}, [tr("Daily update time (router time)", "每日更新时间（路由器时间）")]), hour
				]);
				const proxyField = E('label', { class: 'bft-field', hidden: via.checked ? null : '' }, [
					E('span', {}, [tr("HTTP or SOCKS5h address", "HTTP 或 SOCKS5h 代理地址")]), proxy
				]);
				auto.addEventListener('change', () => { hourField.hidden = !auto.checked; });
				via.addEventListener('change', () => { proxyField.hidden = !via.checked; });
				return E('section', { class: 'cbi-section' }, [
					E('h3', {}, [tr("Update method", "更新方式")]),
					E('div', { class: 'bft-update-options' }, [
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-setting-toggle' }, [auto, tr("Automatically update subscriptions", "自动更新订阅")]),
							hourField
						]),
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-setting-toggle' }, [via, tr("Use a proxy for subscription updates", "使用代理更新订阅")]),
							proxyField
						]),
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-field' }, [E('span', {}, ['User-Agent']), agent])
						]),
						E('div', { class: 'bft-subscription-toolbar' }, [
							button(tr("Save update settings", "保存更新设置"), () => settled(async () => {
								await requireOK(saveOptions(auto.checked ? '1' : '0', hour.value,
									via.checked ? '1' : '0', proxy.value.trim(), agent.value.trim()));
								alert(tr("Update settings saved.", "更新设置已保存。"), 'info');
							}), 'save')
						])
					])
				]);
			};
			const editNode = async (source, index) => {
				if (busy)
					return;
				let node;
				try {
					node = await readNode(source.id, source.revision, String(index));
					if (node.result !== 'ok')
						throw new Error(node.message);
				}
				catch (error) {
					alert(error.message, 'error');
					return;
				}
				const field = (value, attributes = {}) => E('input', {
					type: 'text', class: 'cbi-input-text', value: value || '', spellcheck: 'false', ...attributes
				});
				const label = field(node.label, { maxlength: 160 });
				const server = field(node.server);
				const port = field(node.port, { type: 'number', min: 1, max: 65535 });
				const password = field('', { type: 'password', autocomplete: 'new-password', maxlength: 1024, placeholder: tr("Leave blank to keep the existing value", "留空保留原值") });
				const sni = field(node.sni);
				const obfs = E('select', { class: 'cbi-input-select' }, [
					E('option', { value: '' }, [tr("Off", "关闭")]),
					E('option', { value: 'salamander' }, ['Salamander'])
				]);
				obfs.value = node.obfs || '';
				const obfsPassword = field('', { type: 'password', autocomplete: 'new-password', maxlength: 1024, placeholder: tr("Leave blank to keep the existing value", "留空保留原值") });
				const row = (title, input) => E('label', { class: 'bft-field' }, [E('span', {}, [title]), input]);
				const obfsRow = row(tr("Obfuscation password", "混淆密码"), obfsPassword);
				obfsRow.hidden = !obfs.value;
				obfs.addEventListener('change', () => { obfsRow.hidden = !obfs.value; });
				const error = E('p', { class: 'alert-message warning', role: 'alert', hidden: true });
				ui.showModal(tr("Edit subscription node", "编辑订阅节点"), [
					E('div', { class: 'bft-fields' }, [
						row(tr("Name", "名称"), label), row(tr("Server", "服务器"), server), row(tr("Port", "端口"), port), row(tr("Authentication password", "认证密码"), password),
						row(tr("TLS server name (SNI)", "TLS 服务器名称（SNI）"), sni), row(tr("Obfuscation", "混淆"), obfs), obfsRow
					]),
					E('p', {}, [tr("Saving updates the node list. Select the node to apply it to the running route.", "保存后更新节点列表，选用节点时才应用到运行线路。")]),
					error,
					E('div', { class: 'bft-actions' }, [
						button(tr("Cancel", "取消"), () => ui.hideModal()),
						button(tr("Save node", "保存节点"), event => {
							const control = event.currentTarget;
							control.disabled = true;
							settled(async () => {
								try {
									await requireOK(saveNode(source.id, source.revision, String(index),
										label.value.trim(), server.value.trim(), port.value, password.value,
										sni.value.trim(), obfs.value, obfsPassword.value));
									ui.hideModal();
								}
								catch (failure) {
									error.textContent = failure.message;
									error.hidden = false;
								}
							}).finally(() => { control.disabled = false; });
						}, 'save')
					])
				]);
			};

			const settingsPane = settings ? E('div', { role: 'tabpanel', id: 'bft-tab-settings' }, [
				E('section', { class: 'cbi-section' }, [
					E('h3', {}, [tr("Subscription settings", "订阅设置")]),
					E('div', { class: 'bft-subscription-list' }, [
						...sources.map(renderSource),
						...(draft?.id === '' ? [renderEditor()] : []),
						...(sources.length || draft ? [] : [E('p', {}, [tr("No subscriptions yet.", "当前没有订阅。")])]),
						E('div', { class: 'bft-subscription-controls bft-subscription-toolbar' }, [
							button(tr("Add subscription", "新增订阅"), () => {
								draft = { id: '', revision: '', name: '', url: '' };
								updateView();
							}, 'add', !!draft),
							button(tr("Refresh all subscriptions", "更新全部订阅"), () => settled(() => updateSources(sources)), 'apply', !!draft || !sources.length)
						])
					])
				]), optionsForm()
			]) : null;
			const canInitialize = !status.relay && (status.outlets || []).some(item =>
				item.interface === 'wg_egress' && !item.up && !item.persistent);
			const openTunnelSetup = (source, index) => {
				const fields = [
					[tr("BFT Exit public key", "BFT Exit 公钥"), { maxlength: 44 }],
					['BFT Exit IPv4', { maxlength: 15 }],
					[tr("BFT Exit UDP port", "BFT Exit UDP 端口"), { type: 'number', min: 1, max: 65535 }],
					[tr("Local tunnel IPv4 assigned by BFT Exit", "BFT Exit 分配的本地隧道 IPv4"), { maxlength: 15 }]
				].map(([label, attrs]) => [label, E('input', { class: 'cbi-input-text', required: true, ...attrs })]);
				const error = E('p', { role: 'alert' });
				const form = E('form', {
					submit: async event => {
						event.preventDefault();
						const submit = event.submitter;
						submit.disabled = true;
						try {
							await requireOK(initializeTunnel(source.id, source.revision, String(index),
								...fields.map(([, input]) => input.value.trim())));
							ui.hideModal();
							await settled(async () => {});
						}
						catch (failure) { error.textContent = failure.message; }
						finally { submit.disabled = false; }
					}
				}, [
					E('div', { class: 'bft-fields' }, fields.map(([label, input]) =>
						E('label', { class: 'bft-field' }, [E('span', {}, [label]), input]))),
					error,
					E('div', { class: 'right bft-actions' }, [
						button(tr("Cancel", "取消"), () => ui.hideModal()),
						E('button', { type: 'submit', class: 'btn cbi-button cbi-button-positive' }, [tr("Start tunnel", "启动隧道")])
					])
				]);
				ui.showModal(tr("Set up WireGuard tunnel", "配置 WireGuard 隧道"), [form], 'bft-modal');
			};
			const nodeGroups = groups.filter(source => source.nodes.length);
			const renderNodeGroup = source => E('tbody', {}, [
				E('tr', {}, [E('th', { scope: 'rowgroup', colspan: settings ? 3 : 2, class: 'bft-node-group' }, [source.name])]),
				...source.nodes.map((node, index) => {
					const active = !!(canSwitch && node.active);
					return E('tr', {}, [
						E('th', { scope: 'row', class: 'bft-node-name' }, [node.label]),
						E('td', { class: 'bft-node-status' }, [
							E('span', { class: active ? 'bft-node-active' : null }, [active ? tr("In use", "使用中") : tr("Unused", "未选用")])
						]),
						...(settings ? [E('td', { class: 'bft-node-actions' }, [
							E('div', {}, [
								button(tr("Edit", "编辑"), () => editNode(source, index), 'edit', !!draft),
								...(canInitialize ? [button(tr("Set up WireGuard tunnel", "配置 WireGuard 隧道"), () => openTunnelSetup(source, index), null, !!draft)] : []),
								...(canSwitch && !active ? [
									button(tr("Use for current egress", "用于当前出站"), () => chooseNode(source, index), null, !!draft)
								] : [])
							])
						])] : [])
					]);
				})
			]);
			const nodesPane = E('section', { class: 'cbi-section', role: 'tabpanel', id: 'bft-tab-nodes' }, [
				E('h3', {}, [tr("Subscription nodes", "订阅节点")]),
				...(nodeGroups.length ? [E('table', { class: 'bft-node-table', 'aria-label': tr("Subscription nodes", "订阅节点") }, [
					E('thead', {}, [E('tr', {}, [
						E('th', { scope: 'col' }, [tr("Node name", "节点名称")]),
						E('th', { scope: 'col', class: 'bft-node-status' }, [tr("Status", "状态")]),
						...(settings ? [E('th', { scope: 'col', class: 'bft-node-actions' }, [tr("Actions", "操作")])] : [])
					])]),
					...nodeGroups.map(renderNodeGroup)
				])] : [E('p', {}, [tr("No subscription nodes. Save a URL and select Refresh.", "暂无订阅节点。保存链接后，点击「更新」拉取。")])]),
				...(!canSwitch && nodeGroups.length ?
					[E('p', { class: 'bft-hint' }, [tr("Set up WireGuard from a subscription node, or check the existing local forwarding port.", "尚未找到与本机 UDP 转发匹配的 WireGuard 出口。请检查接口和 Peer 的回环端口。")])] : [])
			]);
			if (!settingsPane) {
				dom.content(body, nodesPane);
				return;
			}
			const tabs = [
				{ key: 'settings', label: tr("Subscriptions", "订阅"), pane: settingsPane },
				{ key: 'nodes', label: tr("Nodes", "节点"), pane: nodesPane }
			];
			const bar = E('ul', { class: 'cbi-tabmenu', role: 'tablist', 'aria-label': tr("Subscriptions", "订阅管理") });
			const switchTab = key => {
				selectedTab = key;
				for (const tab of tabs) {
					const active = tab.key === key;
					tab.pane.hidden = !active;
					tab.entry.className = active ? 'cbi-tab' : 'cbi-tab-disabled';
					tab.link.setAttribute('aria-selected', String(active));
				}
			};
			for (const tab of tabs) {
				tab.link = E('a', {
					id: 'bft-nav-' + tab.key, href: '#bft-tab-' + tab.key, role: 'tab',
					'aria-controls': tab.pane.id,
					click: event => { event.preventDefault(); switchTab(tab.key); }
				}, [tab.label]);
				tab.pane.setAttribute('aria-labelledby', tab.link.id);
				tab.entry = E('li', { role: 'presentation' }, [tab.link]);
				bar.append(tab.entry);
			}
			switchTab(selectedTab);
			dom.content(body, [bar, settingsPane, nodesPane]);
		};

		updateView();
		const asset = name => L.resource('view/device-egress/' + name);
		const favicon = E('link', { rel: 'icon', type: 'image/svg+xml', href: asset('favicon.svg') });
		document.head.append(favicon);
		this.removeFavicon = () => favicon.remove();
		return E('div', { class: 'cbi-map' }, [
			E('link', { rel: 'stylesheet', href: asset('editor-v24.css') }),
			E('h2', { class: 'bft-brand' }, [
				E('img', { src: asset('logo.svg'), alt: '', width: 38, height: 38 }), tr("BFT Exit \u00b7 Subscriptions", "BFT Exit · 订阅管理")
			]), body
		]);
	},

	unload: function() { this.removeFavicon?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
