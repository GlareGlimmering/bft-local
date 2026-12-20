'use strict';
'require baseclass';
'require rpc';
'require dom';
'require view.device-egress.widgets-v56 as widgets';

const tr = widgets.tr;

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
const replaceManual = rpc.declare({
	object: 'luci.device-egress', method: 'editSubscriptionNode',
	params: ['id', 'revision', 'index', 'url'], reject: true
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
const addNode = rpc.declare({
	object: 'luci.device-egress', method: 'addNode', params: ['name', 'url'], reject: true
});

async function loadPage() {
	const writable = L.hasViewPermission();
	return Promise.all([readStatus(), readNodes(), writable ? readSettings() : null, writable ? readOptions() : null]);
}

function alert(message, level) {
	widgets.notify(message, level);
}

const subscriptionErrors = {
	'节点关联不唯一或已变更，请检查重复节点': 'The node changed or matches multiple entries. Check for duplicates.',
	'转发配置回退失败，请检查线路': 'Could not restore the forwarding configuration. Check this route.',
	'请求格式无效': 'Invalid request.',
	'更新选项无效': 'Invalid update settings.',
	'请选择有效的更新时间': 'Choose a valid update time.',
	'User-Agent 或代理地址太长': 'The User-Agent or proxy address is too long.',
	'User-Agent 含无效字符': 'The User-Agent contains invalid characters.',
	'请输入 HTTP 或 SOCKS5h 代理地址和端口': 'Enter an HTTP or SOCKS5h proxy address and port.',
	'代理地址含无效字符': 'The proxy address contains invalid characters.',
	'无法创建订阅目录': 'Could not create the subscription directory.',
	'无法锁定订阅目录': 'Could not lock the subscription directory.',
	'无法创建更新设置临时文件': 'Could not prepare the update settings.',
	'无法保存更新设置': 'Could not save the update settings.',
	'设置已保存，定时服务启动或停止失败': 'Settings saved. The update scheduler could not change state.',
	'节点已变更，请刷新后重试': 'The node changed. Refresh and try again.',
	'无法创建订阅临时文件': 'Could not prepare the subscription.',
	'订阅不存在': 'Subscription not found.',
	'订阅已变更，请刷新后重试': 'The subscription changed. Refresh and try again.',
	'无法删除订阅': 'Could not delete the subscription.',
	'节点参数无效或节点列表已更新': 'Invalid node settings or the node list has changed.',
	'无法保存订阅节点': 'Could not save the node.',
	'请输入订阅名称': 'Enter a subscription name.',
	'订阅链接格式无效': 'Invalid subscription URL.',
	'请输入 HTTPS 订阅链接': 'Enter an HTTPS subscription URL.',
	'订阅链接太长': 'The subscription URL is too long.',
	'无法保存订阅设置': 'Could not save the subscription settings.',
	'订阅中没有受支持的 HY2 节点': 'The subscription contains no supported HY2 nodes.',
	'无法保存订阅': 'Could not save the subscription.'
};

function downloadError(message) {
	if (!message?.startsWith('download:'))
		return subscriptionErrors[message] ? tr(subscriptionErrors[message], message) : message;
	const reason = message.slice(9);
	const errors = {
		wan: tr('WAN unavailable. Check the router uplink.', 'WAN 接口不可用，请检查路由器上行连接。'),
		proxy: tr('Cannot reach the proxy. Check the host and port.', '无法连接指定代理，请检查地址及端口。'),
		dns: tr('Check the subscription hostname and router DNS.', '域名解析失败，请检查订阅域名和路由器 DNS。'),
		connect: tr('Cannot connect to the subscription server.', '无法连接订阅服务器。'),
		tls: tr('TLS handshake interrupted. Check the update route.', 'TLS 握手中断，请检查订阅更新线路。'),
		certificate: tr('Check the certificate, router clock and CA bundle.', '证书校验失败，请检查域名、时间和 CA 证书。'),
		timeout: tr('Download timed out. Check the update route.', '下载超时，请检查订阅更新线路。'),
		redirect: tr('Too many redirects. Check the URL.', '重定向次数过多，请检查链接。'),
		size: tr('Response exceeds 1 MiB.', '响应超过 1 MiB。')
	};
	if (reason.startsWith('http-')) return 'HTTP ' + reason.slice(5) + tr(' — check subscription access.', '，请检查订阅权限。');
	return errors[reason] || tr('Download failed', '下载失败') + ' (' + reason + ')';
}

async function requireOK(request) {
	const result = await request;
	if (result.result !== 'ok')
		throw new Error(downloadError(result.message) || tr("Operation failed", "操作失败"));
}

function button(label, action, style, disabled) {
	return E('button', {
		type: 'button', class: 'bft-button bft-button-kind ' + (style ? 'bft-button-kind-' + style : ''),
		click: action, disabled: disabled || null
	}, [label]);
}

return baseclass.extend({
	load: loadPage,

	render: function(page) {
		const body = E('div', { class: 'bft-library' });
		let editing = 0;
		let busy = false;
		let selectedTab = location.hash === '#bft-tab-nodes' ? 'nodes' : 'settings';

		const updateView = () => {
			const [status, library, settings, options] = page;
			const sources = (settings?.subscriptions || []).filter(source => !source.manual);
			const groups = library.subscriptions || [];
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

			const editSource = source => {
				const name = E('input', { type: 'text', maxlength: 120, required: true, value: source?.name || '' });
				const url = E('input', { type: 'url', maxlength: 4096, required: true, placeholder: 'https://',
					spellcheck: 'false', autocomplete: 'off', value: source?.url || '' });
				nodeDialog(source ? tr('Edit subscription', '编辑订阅') : tr('Add subscription', '新增订阅'),
					[[tr('Name', '名称'), name], [tr('Subscription URL', '订阅链接'), url]],
					tr('Save subscription', '保存订阅'), async () => {
						if (!name.value.trim() || !url.value.trim().startsWith('https://'))
							throw new Error(tr('Enter a name and a valid HTTPS URL.', '请输入名称和有效的 HTTPS 链接。'));
						await requireOK(saveSource(source?.id || '', source?.revision || '', name.value.trim(), url.value.trim()));
					});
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
			const remove = async source => {
				if (await widgets.confirmAction(source.manual ? tr('Delete node?', '删除节点？') : tr('Delete subscription?', '删除订阅？'),
					source.name + ' · ' + (source.manual ? tr('Remove this node from the library? Existing bindings keep their current connection settings.', '仅从节点库删除。已有设备绑定仍使用当前连接配置。') :
						tr('Cached nodes will be removed. Running routes stay unchanged.', '将删除缓存节点，正在运行的线路保持不变。')), tr('Delete', '删除')))
					await settled(() => requireOK(removeSource(source.id, source.revision)));
			};
			const renderSource = source => E('div', { class: 'bft-subscription-row' }, [
				E('div', { class: 'bft-subscription-name' }, [
					E('strong', {}, [source.name]),
					E('small', { class: 'bft-health' }, [
						tr('Nodes: ', '节点数：') + source.count + (source.previousCount != null && source.count !== source.previousCount ?
							' (' + (source.count > source.previousCount ? '+' : '') + (source.count - source.previousCount) + ')' : ''),
						source.updated ? ' · ' + tr('Last success ', '上次成功 ') + new Date(source.updated * 1000).toLocaleString() : tr(' · No update recorded',' · 暂无更新时间')
					]),
					...(source.failed ? [E('small', {class:'bft-health warn'}, [tr('Refresh failed · ', '更新失败 · ') + new Date(source.failed * 1000).toLocaleString()])] : [])
				]),
				E('div', { class: 'bft-subscription-url' }, [source.url]),
				E('div', { class: 'bft-subscription-controls' }, [
					button(tr('Edit', '编辑'), () => editSource(source)),
					button(tr('Refresh', '更新'), () => settled(() => updateSources([source]))),
					button(tr('Delete', '删除'), () => remove(source), 'negative')
				])
			]);
			const nodeDialog = (title, fields, submitLabel, action, extra = []) => {
				const error = E('p', { role: 'alert', hidden: true });
				const submit = E('button', { type: 'submit', class: 'bft-button bft-button-kind bft-button-kind-positive' }, [submitLabel]);
				const form = E('form', {
					submit: async event => {
						event.preventDefault();
						if (busy || submit.disabled) return;
						busy = true;
						submit.disabled = true;
						submit.setAttribute('aria-busy', 'true');
						error.hidden = true;
						try {
							await action();
							close();
							alert(tr('Saved.', '已保存。'), 'info');
							page = await loadPage();
							updateView();
						}
						catch (failure) {
							if (!form.isConnected) alert(failure.message, 'error');
							else {
								error.textContent = failure.message;
								error.hidden = false;
								error.scrollIntoView({ block: 'nearest' });
							}
						}
						finally {
							busy = false;
							submit.disabled = false;
							submit.removeAttribute('aria-busy');
						}
					}
				}, [
					E('div', { class: 'bft-fields' + (fields.length <= 2 ? ' bft-single' : '') }, fields.map(([label, input]) =>
						E('label', { class: 'bft-field' }, [E('span', {}, [label]), input]))),
					...extra, error, E('div', { class: 'bft-actions' }, [button(tr('Cancel', '取消'), () => close()), submit])
				]);
				const close = widgets.open(title, [form]);
				return form;
			};
			const openAddNode = () => {
				const name = E('input', { class: 'bft-input', maxlength: 120, required: true });
				const url = E('input', { type: 'password', class: 'bft-input', maxlength: 4096,
					placeholder: 'hysteria2://…', spellcheck: 'false', autocomplete: 'off', required: true });
				nodeDialog(tr('Add node', '添加节点'), [[tr('Name', '名称'), name], [tr('Node URL', '节点 URL'), url]],
					tr('Save', '保存'), () => requireOK(addNode(name.value.trim(), url.value.trim())));
			};
			const overwriteNode = (source, node, index) => {
				const url = E('input', { type: 'password', class: 'bft-input', maxlength: 4096,
					spellcheck: 'false', autocomplete: 'new-password', required: true });
				const help = tr('Paste one hysteria2:// or hy2:// link. The node name stays the same.',
					'粘贴一条 hysteria2:// 或 hy2:// 链接，保留当前节点名。');
				nodeDialog(tr('Overwrite node', '覆盖节点') + ' · ' + node.label,
					[[tr('New HY2 link', '新的 HY2 链接'), url]], tr('Overwrite', '确认覆盖'), async () => {
						const value = url.value.trim();
						if (!/^(hysteria2|hy2):\/\//.test(value) || /[\r\n]/.test(value)) throw new Error(help);
						const result = await replaceManual(source.id, source.revision, String(index), value);
						if (result.result !== 'ok')
							throw new Error(result.message === '节点参数无效或节点列表已更新' ?
								tr('Check the HY2 link and TLS verification. The original node was kept.', '请检查 HY2 链接及 TLS 验证设置。已保留原节点。') : downloadError(result.message));
					}, [E('p', { class: 'bft-hint' }, [help]),
						...(node.outlets?.length ? [E('p', { class: 'bft-hint' }, [
							tr('Bound routes will reconnect using the new link. Device bindings and keys stay the same.',
								'覆盖后关联线路将使用新链接重连，设备绑定和公钥保持不变。')])] : [])]);
			};
			const optionsForm = () => {
				const auto = E('input', { type: 'checkbox' });
				auto.checked = options.auto === '1';
				const hour = E('select', { class: 'bft-input' }, Array.from({ length: 24 }, (_, value) =>
					E('option', { value }, [String(value).padStart(2, '0') + ':00'])));
				hour.value = options.hour;
				const agent = E('input', { type: 'text', class: 'bft-input', value: options.userAgent,
					maxlength: 256, placeholder: 'v2rayN', spellcheck: 'false' });
				const hourField = E('label', { class: 'bft-field', hidden: auto.checked ? null : '' }, [
					E('span', {}, [tr("Daily update time (router time)", "每日更新时间（路由器时间）")]), hour
				]);
				auto.addEventListener('change', () => { hourField.hidden = !auto.checked; });
				return E('section', { class: 'bft-card' }, [
					E('h3', {}, [tr("Update method", "更新方式")]),
					E('div', { class: 'bft-update-options' }, [
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-setting-toggle' }, [auto, tr("Automatically update subscriptions", "自动更新订阅")]),
							hourField
						]),
						E('div', { class: 'bft-update-column' }, [
							E('label', { class: 'bft-field' }, [E('span', {}, ['User-Agent']), agent])
						]),
						E('div', { class: 'bft-subscription-toolbar' }, [
							button(tr("Save update settings", "保存更新设置"), () => settled(async () => {
								await requireOK(saveOptions(auto.checked ? '1' : '0', hour.value,
									options.via, options.proxy, agent.value.trim()));
								alert(tr("Update settings saved.", "更新设置已保存。"), 'info');
							}), 'save')
						])
					])
				]);
			};
			const editNode = async (source, index) => {
				if (busy)
					return;
				const ticket = ++editing;
				let node;
				try {
					node = await readNode(source.id, source.revision, String(index));
					if (ticket !== editing || !body.isConnected || document.querySelector('dialog.bft-dialog[open]')) return;
					if (node.result !== 'ok')
						throw new Error(downloadError(node.message));
				}
				catch (error) {
					alert(error.message, 'error');
					return;
				}
				const field = (value, attributes = {}) => E('input', {
					type: 'text', class: 'bft-input', value: value || '', spellcheck: 'false', ...attributes
				});
				const label = field(node.label, { maxlength: 160 });
				const server = field(node.server);
				const port = field(node.port, { type: 'number', min: 1, max: 65535 });
				const password = field('', { type: 'password', autocomplete: 'new-password', maxlength: 1024, placeholder: tr("Leave blank to keep the existing value", "留空保留原值") });
				const sni = field(node.sni);
				const obfs = E('select', { class: 'bft-input' }, [
					E('option', { value: '' }, [tr("Off", "关闭")]),
					E('option', { value: 'salamander' }, ['Salamander'])
				]);
				obfs.value = node.obfs || '';
				const obfsPassword = field('', { type: 'password', autocomplete: 'new-password', maxlength: 1024, placeholder: tr("Leave blank to keep the existing value", "留空保留原值") });
				const form = nodeDialog(tr('Edit node', '编辑节点'), [
					[tr('Name', '名称'), label], [tr('Server', '服务器'), server], [tr('Port', '端口'), port],
					[tr('Authentication password', '认证密码'), password], [tr('TLS server name (SNI)', 'TLS 服务器名称（SNI）'), sni],
					[tr('Obfuscation', '混淆'), obfs], [tr('Obfuscation password', '混淆密码'), obfsPassword]
				], tr('Save node', '保存节点'), () => requireOK(saveNode(source.id, source.revision, String(index),
					label.value.trim(), server.value.trim(), port.value, password.value, sni.value.trim(), obfs.value, obfsPassword.value)),
					[E('p', { class: 'bft-hint' }, [tr('Saving updates all routes using this node. Connection changes trigger a reconnect.', '保存后同步更新使用此节点的线路。连接参数改变时，相关线路会重连。')])]);
				const obfsRow = obfsPassword.closest('label');
				obfsRow.hidden = !obfs.value;
				obfs.addEventListener('change', () => { obfsRow.hidden = !obfs.value; });
			};

			const settingsPane = settings ? E('div', { role: 'tabpanel', id: 'bft-tab-settings' }, [
				E('section', { class: 'bft-card' }, [
					E('h3', {}, [tr("Subscription settings", "订阅设置")]),
					E('div', { class: 'bft-subscription-list' }, [
						...sources.map(renderSource),

						...(sources.length ? [] : [E('p', {}, [tr("No subscriptions yet.", "当前没有订阅。")])]),
						E('div', { class: 'bft-subscription-controls bft-subscription-toolbar' }, [
							button(tr("Add subscription", "新增订阅"), () => editSource(null), 'add'),
							button(tr("Refresh all subscriptions", "更新全部订阅"), () => settled(() => updateSources(sources)), 'apply', !sources.length)
						])
					])
				]), optionsForm()
			]) : null;
			const nodeGroups = groups.filter(source => source.nodes.length);
			const renderNode = (source, node, index) => {
				const active = !!node.outlets?.length;
				const pub = active ? status.outlets?.find(item => item.interface === node.outlets[0])?.public_key :
					status.pending_keys?.[source.id + '-' + index];
				return E('li', { class: 'bft-node-row' }, [
					E('div', { class: 'bft-node-heading' }, [
						E('strong', { class: 'bft-node-name' }, [node.label]),
						...(node.endpoint ? [E('span', { class: 'bft-node-endpoint' }, [node.endpoint])] : []),
						...(pub && !active ? [E('span', { class: 'bft-key-mask' }, [tr('Public key hidden', '公钥已隐藏')])] : [])
					]),
					E('span', { class: 'bft-node-status' + (active ? ' bft-node-active' : '') },
						[active ? tr('In use · ', '已选用 · ') + (status.bindings || []).filter(b => node.outlets.includes(b.interface)).length + tr(' devices', ' 台设备') : tr('Available', '可选用')]),
					...(settings ? [E('div', { class: 'bft-node-actions' }, [
						...(pub ? [button(tr('Copy Local key', '复制 Local 公钥'), async event => {
							try {
								await widgets.copyText(event.currentTarget, pub);
								widgets.notify(tr('Local public key copied.', '已复制 Local 公钥。'), 'info');
							} catch (_) { widgets.notify(tr('Could not copy the public key.', '无法复制公钥。'), 'warning'); }
						}, 'edit')] : []),
						button(tr('Edit', '编辑'), () => editNode(source, index), 'edit'),
						...(source.manual ? [
							button(tr('Delete', '删除'), () => remove({ ...source, name: node.label }), 'negative'),
							button(tr('Overwrite', '覆盖'), () => overwriteNode(source, node, index), 'edit')
						] : [])
					])] : [])
				]);
			};
			const nodesPane = E('section', { class: 'bft-card bft-nodes', role: 'tabpanel', id: 'bft-tab-nodes' }, [
				E('div', { class: 'bft-nodes-toolbar' }, [
					E('h3', {}, [tr('Nodes', '节点')]),
					...(settings ? [E('button', { id: 'bft-add-node', type: 'button', class: 'bft-button bft-button-kind bft-button-kind-add', click: openAddNode },
						[tr('Add node', '添加节点')])] : [])
				]),
				...(nodeGroups.length ? [
					...nodeGroups.filter(source => !source.manual).map(source =>
						E('section', { class: 'bft-node-card' }, [
							E('h4', {}, [source.name]),
							E('ul', {}, source.nodes.map((node, index) => renderNode(source, node, index)))
						])),
					...(nodeGroups.some(source => source.manual) ? [E('section', { class: 'bft-node-card' }, [
						E('h4', {}, [tr('Manually added', '手动添加')]),
						E('ul', {}, nodeGroups.filter(source => source.manual)
							.flatMap(source => source.nodes.map((node, index) => renderNode(source, node, index))))
					])] : [])
				] : [E('p', { class: 'bft-nodes-empty' }, [tr('No nodes yet. Add a node or refresh a subscription.', '暂无节点。可以添加节点或更新订阅。')])])
			]);
			if (!settingsPane) {
				dom.content(body, nodesPane);
				return;
			}
			const tabs = [
				{ key: 'settings', label: tr("Subscriptions", "订阅"), pane: settingsPane },
				{ key: 'nodes', label: tr("Nodes", "节点"), pane: nodesPane }
			];
			const bar = E('ul', { class: 'bft-tabmenu', role: 'tablist', 'aria-label': tr("Subscriptions", "订阅管理") });
			const switchTab = key => {
				editing++;
				selectedTab = key;
				for (const tab of tabs) {
					const active = tab.key === key;
					tab.pane.hidden = !active;
					tab.entry.className = active ? 'bft-tab' : 'bft-tab-inactive';
					tab.link.setAttribute('aria-selected', String(active));
					tab.link.tabIndex = active ? 0 : -1;
				}
			};
			for (const tab of tabs) {
				tab.link = E('a', {
					id: 'bft-nav-' + tab.key, href: '#bft-tab-' + tab.key, role: 'tab',
					'aria-controls': tab.pane.id,
					click: event => { event.preventDefault(); switchTab(tab.key); history.replaceState(null, '', '#bft-tab-' + tab.key); },
					keydown: event => {
						if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
						event.preventDefault();
						const target = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : tabs.find(item => item !== tab);
						target.link.click();
						target.link.focus();
					}
				}, [tab.label]);
				tab.pane.setAttribute('aria-labelledby', tab.link.id);
				tab.entry = E('li', { role: 'presentation' }, [tab.link]);
				bar.append(tab.entry);
			}
			switchTab(selectedTab);
			dom.content(body, [bar, E('div', { class: 'bft-tabpanes' }, [settingsPane, nodesPane])]);
		};

		updateView();
		return body;
	}
});
