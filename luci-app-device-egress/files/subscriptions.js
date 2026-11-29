'use strict';
'require view';
'require rpc';
'require dom';
'require ui';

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
		throw new Error(result.message || '操作失败');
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
						alert('请输入订阅名称和有效的 HTTPS 链接。', 'warning');
						return;
					}
					await settled(async () => {
						await requireOK(saveSource(draft.id, draft.revision, name.value.trim(), value));
						draft = undefined;
						alert('订阅设置已保存。', 'info');
					});
				};
				return E('form', { submit: save, class: 'bft-subscription-edit' }, [
					E('label', { class: 'bft-field' }, [E('span', {}, ['名称']), name]),
					E('label', { class: 'bft-field' }, [E('span', {}, ['订阅链接']), url]),
					E('div', { class: 'bft-actions' }, [
						button('取消', () => { draft = undefined; updateView(); }),
						E('button', { type: 'submit', class: 'btn cbi-button cbi-button-save' }, ['保存订阅设置'])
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
					alert('订阅更新失败：' + failures.join('；'), 'error');
				if (targets.length > failures.length)
					alert('已更新 ' + (targets.length - failures.length) + ' 条订阅。', 'info');
			};
			const renderSource = source => E('div', { class: 'bft-subscription-row' }, [
				E('strong', { class: 'bft-subscription-name' }, [source.name]),
				...(draft?.id === source.id ? [renderEditor()] : [
					E('div', { class: 'bft-subscription-url' }, [source.url]),
					E('div', { class: 'bft-subscription-controls' }, [
						button('编辑', () => { draft = { ...source }; updateView(); }, null, !!draft),
						button('更新', () => settled(() => updateSources([source])), null, !!draft),
						button('删除', () => {
							if (window.confirm('删除此订阅及缓存节点？当前转发配置会保留。'))
								settled(() => requireOK(removeSource(source.id, source.revision)));
						}, 'negative', !!draft)
					])
				])
			]);
			const chooseNode = (source, index) => {
				if (window.confirm('切换中转节点会重启共享转发，使用该出站的设备会短暂断开。继续？'))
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
					E('span', {}, ['每日更新时间（路由器时间）']), hour
				]);
				const proxyField = E('label', { class: 'bft-field', hidden: via.checked ? null : '' }, [
					E('span', {}, ['HTTP 或 SOCKS5h 代理地址']), proxy
				]);
				auto.addEventListener('change', () => { hourField.hidden = !auto.checked; });
				via.addEventListener('change', () => { proxyField.hidden = !via.checked; });
				return E('section', { class: 'cbi-section' }, [
					E('h3', {}, ['更新方式']),
					E('div', { class: 'bft-update-options' }, [
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-setting-toggle' }, [auto, '自动更新订阅']),
							hourField
						]),
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-setting-toggle' }, [via, '使用代理更新订阅']),
							proxyField
						]),
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-field' }, [E('span', {}, ['User-Agent']), agent])
						]),
						E('div', { class: 'bft-subscription-toolbar' }, [
							button('保存更新设置', () => settled(async () => {
								await requireOK(saveOptions(auto.checked ? '1' : '0', hour.value,
									via.checked ? '1' : '0', proxy.value.trim(), agent.value.trim()));
								alert('更新设置已保存。', 'info');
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
				const password = field('', { type: 'password', autocomplete: 'new-password', maxlength: 1024, placeholder: '留空保留原值' });
				const sni = field(node.sni);
				const obfs = E('select', { class: 'cbi-input-select' }, [
					E('option', { value: '' }, ['关闭']),
					E('option', { value: 'salamander' }, ['Salamander'])
				]);
				obfs.value = node.obfs || '';
				const obfsPassword = field('', { type: 'password', autocomplete: 'new-password', maxlength: 1024, placeholder: '留空保留原值' });
				const row = (title, input) => E('label', { class: 'bft-field' }, [E('span', {}, [title]), input]);
				const obfsRow = row('混淆密码', obfsPassword);
				obfsRow.hidden = !obfs.value;
				obfs.addEventListener('change', () => { obfsRow.hidden = !obfs.value; });
				const error = E('p', { class: 'alert-message warning', role: 'alert', hidden: true });
				ui.showModal('编辑订阅节点', [
					E('div', { class: 'bft-fields' }, [
						row('名称', label), row('服务器', server), row('端口', port), row('认证密码', password),
						row('TLS 服务器名称（SNI）', sni), row('混淆', obfs), obfsRow
					]),
					E('p', {}, ['保存后更新节点列表，选用节点时才应用到运行线路。']),
					error,
					E('div', { class: 'bft-actions' }, [
						button('取消', () => ui.hideModal()),
						button('保存节点', event => {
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
					E('h3', {}, ['订阅设置']),
					E('div', { class: 'bft-subscription-list' }, [
						...sources.map(renderSource),
						...(draft?.id === '' ? [renderEditor()] : []),
						...(sources.length || draft ? [] : [E('p', {}, ['当前没有订阅。'])]),
						E('div', { class: 'bft-subscription-controls bft-subscription-toolbar' }, [
							button('新增订阅', () => {
								draft = { id: '', revision: '', name: '', url: '' };
								updateView();
							}, 'add', !!draft),
							button('更新全部订阅', () => settled(() => updateSources(sources)), 'apply', !!draft || !sources.length)
						])
					])
				]), optionsForm()
			]) : null;
			const nodeGroups = groups.filter(source => source.nodes.length);
			const renderNodeGroup = source => E('tbody', {}, [
				E('tr', {}, [E('th', { scope: 'rowgroup', colspan: settings ? 3 : 2, class: 'bft-node-group' }, [source.name])]),
				...source.nodes.map((node, index) => {
					const active = !!(canSwitch && node.active);
					return E('tr', {}, [
						E('th', { scope: 'row', class: 'bft-node-name' }, [node.label]),
						E('td', { class: 'bft-node-status' }, [
							E('span', { class: active ? 'bft-node-active' : null }, [active ? '使用中' : '未选用'])
						]),
						...(settings ? [E('td', { class: 'bft-node-actions' }, [
							E('div', {}, [
								button('编辑', () => editNode(source, index), 'edit', !!draft),
								...(canSwitch && !active ? [
									button('用于当前出站', () => chooseNode(source, index), null, !!draft)
								] : [])
							])
						])] : [])
					]);
				})
			]);
			const nodesPane = E('section', { class: 'cbi-section', role: 'tabpanel', id: 'bft-tab-nodes' }, [
				E('h3', {}, ['订阅节点']),
				...(nodeGroups.length ? [E('table', { class: 'bft-node-table', 'aria-label': '订阅节点' }, [
					E('thead', {}, [E('tr', {}, [
						E('th', { scope: 'col' }, ['节点名称']),
						E('th', { scope: 'col', class: 'bft-node-status' }, ['状态']),
						...(settings ? [E('th', { scope: 'col', class: 'bft-node-actions' }, ['操作'])] : [])
					])]),
					...nodeGroups.map(renderNodeGroup)
				])] : [E('p', {}, ['暂无订阅节点。保存链接后，点击「更新」拉取。'])]),
				...(!canSwitch && nodeGroups.length ?
					[E('p', { class: 'bft-hint' }, ['尚未找到与本机 UDP 转发匹配的 WireGuard 出口。请检查接口和 Peer 的回环端口。'])] : [])
			]);
			if (!settingsPane) {
				dom.content(body, nodesPane);
				return;
			}
			const tabs = [
				{ key: 'settings', label: '订阅', pane: settingsPane },
				{ key: 'nodes', label: '节点', pane: nodesPane }
			];
			const bar = E('ul', { class: 'cbi-tabmenu', role: 'tablist', 'aria-label': '订阅管理' });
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
			E('link', { rel: 'stylesheet', href: asset('editor-v22.css') }),
			E('h2', { class: 'bft-brand' }, [
				E('img', { src: asset('logo.svg'), alt: '', width: 38, height: 38 }), 'BFT Local · 订阅管理'
			]), body
		]);
	},

	unload: function() { this.removeFavicon?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
