'use strict';
'require view';
'require rpc';
'require dom';
'require ui';
'require poll';

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'status', reject: true });
const readHomeProxy = rpc.declare({
	object: 'luci.device-egress',
	method: 'homeproxyNodes',
	params: ['revision'],
	reject: true
});
const bindDevice = rpc.declare({
	object: 'luci.device-egress',
	method: 'bind',
	params: ['ip', 'mac', 'dns', 'outlet'],
	reject: true
});
const unbindDevice = rpc.declare({ object: 'luci.device-egress', method: 'unbind', params: ['ip'], reject: true });
const setPeerKey = rpc.declare({
	object: 'luci.device-egress',
	method: 'setPeerKey',
	params: ['outlet', 'current', 'key'],
	reject: true
});
const setRelayTarget = rpc.declare({
	object: 'luci.device-egress',
	method: 'setRelayTarget',
	params: ['current', 'address', 'port'],
	reject: true
});

const rotateLocalKey = rpc.declare({
	object: 'luci.device-egress',
	method: 'rotateLocalKey',
	params: ['outlet', 'current'],
	reject: true
});

function detail(label, value) {
	return E('div', { class: 'cbi-value' }, [
		E('span', { class: 'cbi-value-title' }, [label]),
		E('div', { class: 'cbi-value-field' }, [value])
	]);
}

function deviceLabel(device) {
	const sources = { dhcp: 'DHCP', neighbor: 'ARP 邻居', binding: '已保存绑定' };
	return [device.name === '*' ? '' : device.name, device.mac,
		sources[device.source]].filter(Boolean).join(' · ');
}

return view.extend({
	load: function() {
		return Promise.all([readStatus(), readHomeProxy('').catch(() => ({}))]);
	},

	render: function([state, homeproxyNodes]) {
		const body = E('div');
		const nodeList = E('div');
		let drafts = [];
		let stateOutlets = [];
		const syncNodeChoices = () => {
			const nodes = homeproxyNodes.nodes || [];
			const links = homeproxyNodes.links || [];
			const choices = stateOutlets.map(item => {
				const link = links.find(entry => entry.interface === item.interface);
				const node = link && nodes.find(entry => entry.id === link.node);
				const name = node ? node.label + ' · ' + item.interface : item.interface;
				return { value: item.interface, label: name + (item.up ? '' : '（未启动）') };
			});
			for (const node of nodes) {
				if (!links.some(link => link.node === node.id && choices.some(choice => choice.value === link.interface)))
					choices.push({ value: 'hp:' + node.id, label: node.label + '（未关联 WG 出口）', disabled: true });
			}
			for (const outlet of body.querySelectorAll('.device-egress-outlet')) {
				const previous = outlet.value || outlet.dataset.initial;
				dom.content(outlet, [
					E('option', { value: '' }, ['选择出站']),
					...choices.map(choice => E('option', { value: choice.value, disabled: choice.disabled || null }, [choice.label]))
				]);
				outlet.value = stateOutlets.some(item => item.interface === previous) ? previous : '';
				delete outlet.dataset.initial;
			}
			dom.content(nodeList, nodes.length
				? nodes.map(node => E('div', {}, [node.label + (node.type ? ' · ' + node.type : '')]))
				: E('span', {}, ['未读取到已保存的节点']));
		};
		const renderIntoBody = next => {
			dom.content(body, renderStatus(next));
			syncNodeChoices();
		};
		this.updateHomeProxy = () => readHomeProxy(homeproxyNodes.revision || '').then(next => {
			if (next.nodes) {
				homeproxyNodes = next;
				syncNodeChoices();
			}
		}).catch(() => {});
		let busy = false;
		const refresh = () => readStatus().then(renderIntoBody).then(this.updateHomeProxy);
		const run = async (button, action) => {
			if (busy)
				return;

			busy = true;
			button.disabled = true;
			try {
				const result = await action();
				if (result && result.result !== 'ok') {
					const pending = result.result === 'pending';
					const caption = pending ? '已保存绑定，专用路由暂不可用。' : '操作失败。';
					ui.addNotification(null, E('p', {}, [caption, ' ', result.message || '']), pending ? 'warning' : 'error');
				}
				await refresh();
			}
			catch (error) {
				ui.addNotification(null, E('p', {}, ['无法读取或更新设备出口。', ' ', error.message || '']), 'error');
			}
			finally {
				busy = false;
				button.disabled = false;
			}
		};
		const renderKeys = (outlet, writable) => {
			const rows = [
				E('p', {}, [(outlet.up ? '接口已启动' : '接口未启动') + ' · 最近握手 ' +
					(outlet.handshake ? new Date(outlet.handshake * 1000).toLocaleString() : '无记录')]),
				E('input', { type: 'text', class: 'cbi-input-text', size: 44,
					value: outlet.public_key || '', readonly: true, spellcheck: 'false' })
			];
			if (writable && outlet.public_key)
				rows.push(E('button', {
					type: 'button', class: 'btn cbi-button',
					click: event => {
						if (window.confirm('立即生成并切换本机密钥？该出口上的所有设备会断网，直到落地更新本机公钥。'))
							run(event.currentTarget, () => rotateLocalKey(outlet.interface, outlet.public_key));
					}
				}, ['随机生成本机公钥']));
			return detail(outlet.interface, E('div', {}, rows));
		};
		const renderRelay = (relay, writable, outlet) => {
			const current = relay.address + ':' + relay.port;
			const address = E('input', {
				type: 'text', class: 'cbi-input-text', inputmode: 'decimal', maxlength: 15,
				value: relay.address, readonly: !writable || null
			});
			const port = E('input', {
				type: 'number', class: 'cbi-input-text', min: 1, max: 65535,
				value: relay.port, readonly: !writable || null
			});
			const controls = [
				E('p', {}, ['本机监听 127.0.0.1:' + relay.listen + ' · ' + (relay.running ? '运行中' : '未监听')]),
				E('label', {}, ['落地 IPv4 ', address]),
				E('label', {}, ['落地 UDP 端口 ', port])
			];
			if (writable && outlet?.peer_editable) {
				const key = E('input', { type: 'text', class: 'cbi-input-text', size: 44,
					value: outlet.peer_key, maxlength: 44, spellcheck: 'false' });
				controls.push(E('label', {}, ['落地公钥 ', key]));
				controls.push(E('button', { type: 'button', class: 'btn cbi-button', click: event => {
					if (window.confirm('替换落地公钥？使用此出口的设备将在重新握手前断流。'))
						run(event.currentTarget, () => setPeerKey(outlet.interface, outlet.peer_key, key.value.trim()))
							.then(() => ui.hideModal());
				} }, ['更新落地公钥']));
			}
			if (writable) {
				controls.push(E('p', {}, ['这里的目标须与中转面板的 UDP 出站一致。保存时会重启运行中的本机 UDP 转发。']));
				controls.push(E('button', {
					type: 'button', class: 'btn cbi-button',
					click: event => {
						const host = address.value.trim();
						const udpPort = port.value;
						if (host + ':' + udpPort !== current &&
							window.confirm('将本机 UDP 转发目标改为 ' + host + ':' + udpPort + '？'))
							run(event.currentTarget, () => setRelayTarget(current, host, udpPort))
								.then(() => ui.hideModal());
					}
				}, ['保存转发目标']));
			}
			return detail('落地参数', E('div', {}, [
				E('span', {}, [current + ' · ']),
				E('button', {
					type: 'button', class: 'btn cbi-button',
					click: () => {
						if (!busy)
							ui.showModal('编辑共享出站', [
								...controls,
								E('button', { type: 'button', class: 'btn cbi-button', click: () => ui.hideModal() }, ['关闭'])
							]);
					}
				}, [writable ? '编辑' : '查看'])
			]));
		};
		const renderStatus = data => {
			const bindings = data.bindings || [];
			const outlets = data.outlets || [];
			stateOutlets = outlets;
			const devices = data.devices || [];
			const writable = L.hasViewPermission();
			const homeproxy = { running: '运行中', stopped: '已停止', absent: '未安装' }[data.homeproxy] || '未知';
			const bindingRows = bindings.map(binding => {
				const status = binding.policy_ready ? '路由就绪' : binding.guard_loaded ? '已阻断，等待专用路由' : '防回退规则缺失';
				const children = [
					E('span', {}, [binding.interface + ' · DNS ' + binding.dns + ' · ' + status +
						' · 阻断 ' + binding.drops + ' 包'])
				];
				if (binding.diagnostic)
					children.push(E('div', {}, [binding.diagnostic]));
				if (writable) {
					children.push(E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-negative',
						click: event => {
							if (window.confirm('解除 ' + binding.ip + ' 的绑定后，它将恢复普通路由。继续吗？'))
								run(event.currentTarget, () => unbindDevice(binding.ip));
						}
					}, ['解除绑定']));
				}
				return detail(binding.ip + '/32 · ' + binding.mac, E('div', {}, children));
			});
			const controls = [];
			if (writable) {
				const available = devices.filter(device =>
					!bindings.some(binding => binding.ip === device.ip || binding.mac === device.mac));
				if (available.length || drafts.length) {
					const openBinding = (original, index) => {
						if (busy)
							return;
						const draft = original ? { ...original } : { ip: '', outlet: '', dns: '1.1.1.1' };
						const selector = E('select', {
							id: 'device-egress-dialog-client', class: 'cbi-input-select',
							change: event => { draft.ip = event.target.value; }
						}, [
							E('option', { value: '' }, ['选择设备']),
							...available.map(device => E('option', { value: device.ip }, [device.ip + '/32 · ' + deviceLabel(device)]))
						]);
						selector.value = available.some(device => device.ip === draft.ip) ? draft.ip : '';
						const outlet = E('select', {
							id: 'device-egress-dialog-outlet', class: 'cbi-input-select device-egress-outlet',
							'data-initial': draft.outlet, change: event => { draft.outlet = event.target.value; }
						});
						const profile = E('div');
						const updateProfile = () => {
							const selected = outlets.find(item => item.interface === draft.outlet);
							const relay = data.relay;
							const fields = [];
							const input = (name, initial, attr) => E('input', {
								type: 'text', class: 'cbi-input-text', value: draft[name] ?? initial, ...attr,
								input: event => { draft[name] = event.target.value.trim(); }
							});
							if (selected?.peer_editable)
								fields.push(detail('落地公钥', input('peer', selected.peer_key, { maxlength: 44 })));
							if (relay && Number(selected?.relay_listen) === relay.listen) {
								fields.push(detail('落地 IPv4', input('host', relay.address, { maxlength: 15 })));
								fields.push(detail('落地 UDP 端口', input('port', relay.port, { maxlength: 5 })));
							}
							dom.content(profile, fields);
						};
						outlet.addEventListener('change', () => {
							delete draft.peer;
							delete draft.host;
							delete draft.port;
							updateProfile();
						});
						updateProfile();
						const dns = E('input', {
							id: 'device-egress-dialog-dns', type: 'text', value: draft.dns,
							class: 'cbi-input-text', inputmode: 'decimal', maxlength: 15,
							input: event => { draft.dns = event.target.value; }
						});
						const error = E('p', { class: 'alert-message warning', role: 'alert', hidden: true });
						const dialog = E('dialog', { 'aria-labelledby': 'device-egress-editor-title' });
						dom.content(dialog, [
							E('h3', { id: 'device-egress-editor-title' }, [original ? '编辑规则' : '新增规则']),
							detail(E('label', { for: selector.id }, ['源 IPv4 CIDR']), selector),
							detail(E('label', { for: outlet.id }, ['出站']), outlet),
							profile,
							detail(E('label', { for: dns.id }, ['隧道内 DNS（IPv4）']), dns),
							error,
							E('button', { type: 'button', class: 'btn cbi-button', click: () => dialog.close() }, ['取消']),
							E('button', {
								type: 'button', class: 'btn cbi-button cbi-button-positive',
								click: () => {
									if (!selector.value || !outlet.value || !dns.value.trim() ||
										drafts.some(item => item !== original && item.ip === selector.value)) {
										error.textContent = '请选择尚未添加的设备、出站，并填写 DNS。';
										error.hidden = false;
										return;
									}
									if (original)
										drafts[index] = draft;
									else
										drafts.push(draft);
									dialog.close();
									renderIntoBody(data);
								}
							}, ['保存草稿'])
						]);
						dialog.addEventListener('close', () => dialog.remove());
						body.append(dialog);
						syncNodeChoices();
						dialog.showModal();
					};
					drafts.forEach((draft, index) => {
						controls.push(detail(draft.ip + '/32', E('div', {}, [
							E('span', {}, [draft.outlet + ' · DNS ' + draft.dns + ' · 待应用 ']),
							E('button', { type: 'button', class: 'btn cbi-button',
								click: () => openBinding(draft, index) }, ['编辑草稿']),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => {
								if (busy)
									return;
								drafts.splice(index, 1);
								renderIntoBody(data);
							} }, ['删除草稿'])
						])));
					});
					controls.push(E('button', {
						type: 'button', class: 'btn cbi-button',
						disabled: drafts.length >= available.length || null,
						click: () => openBinding(null, -1)
					}, ['新增规则']));
					controls.push(E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-positive',
						disabled: data.offload || !drafts.length || !available.length || null,
						click: event => {
							const entries = drafts.map(draft => ({
								draft, device: available.find(device => device.ip === draft.ip)
							}));
							if (entries.some(({ draft, device }) => !device || !draft.dns.trim() ||
								!outlets.some(item => item.interface === draft.outlet)) ||
								new Set(entries.map(({ device }) => device.mac)).size !== entries.length) {
								ui.addNotification(null, E('p', {}, ['请为每行选择不同的设备、出站，并填写 DNS。']), 'warning');
								return;
							}
							if (!window.confirm('应用 ' + entries.length + ' 条规则？设备的专用出站不可用时，该设备将断网。'))
								return;

							const hasEndpointEdit = entries.some(({ draft }) => ['peer', 'host', 'port'].some(field => draft[field] !== undefined));
							if (hasEndpointEdit && (entries.length !== 1 ||
								!window.confirm('落地配置属于共享出站，会影响该出口上所有绑定。不同时提交其他规则。继续？'))) {
								if (entries.length !== 1)
									ui.addNotification(null, E('p', {}, ['修改共享落地配置时，请单独应用一条规则。']), 'warning');
								return;
							}
							run(event.currentTarget, async () => {
								for (const { draft, device } of entries) {
									try {
										const selected = outlets.find(item => item.interface === draft.outlet);
										const relay = data.relay;
										const current = relay && relay.address + ':' + relay.port;
										const host = draft.host ?? relay?.address;
										const port = String(draft.port ?? relay?.port);
										let targetChanged = false;
										let peerChanged = false;
										try {
											if (current && Number(selected.relay_listen) === relay.listen && host + ':' + port !== current) {
												const target = await setRelayTarget(current, host, port);
												if (target.result !== 'ok') throw new Error(target.message);
												targetChanged = true;
											}
											if (draft.peer !== undefined && draft.peer !== selected.peer_key) {
												const peer = await setPeerKey(selected.interface, selected.peer_key, draft.peer);
												if (peer.result !== 'ok') throw new Error(peer.message);
												peerChanged = true;
											}
											const result = await bindDevice(device.ip, device.mac, draft.dns.trim(), draft.outlet);
										if (result.result !== 'ok' && result.result !== 'pending') throw new Error(result.message);
											if (result.result === 'ok' || result.result === 'pending')
												drafts = drafts.filter(item => item !== draft);
										if (result.result !== 'ok')
											ui.addNotification(null, E('p', {}, [device.ip + ' · ' +
												(result.message || '操作失败。')]), result.result === 'pending' ? 'warning' : 'error');
										}
										catch (error) {
											const restorations = [];
											if (peerChanged) restorations.push(() => setPeerKey(selected.interface, draft.peer, selected.peer_key));
											if (targetChanged) restorations.push(() => setRelayTarget(host + ':' + port, relay.address, String(relay.port)));
											let failed = false;
											for (const restore of restorations) {
												try { failed = (await restore()).result !== 'ok' || failed; }
												catch (_) { failed = true; }
											}
											throw new Error(error.message + (failed ? ' 共享出站未能完整恢复，请检查。' : ''));
										}
									}
									catch (error) {
										ui.addNotification(null, E('p', {}, [device.ip + ' · ' + error.message]), 'error');
									}
								}
							});
						}
					}, ['应用待保存规则']));
				}
				else {
					controls.push(E('p', {}, ['暂无可绑定的局域网设备。']));
				}
				if (data.offload)
					controls.push(E('p', { class: 'alert-message warning' }, ['绑定前请关闭软件和硬件流量分载。']));
			}
			return [
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, ['出口状态']),
					detail('HomeProxy', homeproxy + ' · singtun0 ' + (data.homeproxy_tun ? '已启动' : '未启动')),
					detail('HomeProxy 出站节点', nodeList),
					E('p', {}, ['已关联 WG 的 HomeProxy 节点可按名称选择。其他节点需先准备对应的 WG 出口。']),
					E('button', { type: 'button', class: 'btn cbi-button', click: event => run(event.currentTarget, () => null) }, ['刷新'])
				]),
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, ['本机 WireGuard 公钥']),
					...outlets.map(item => renderKeys(item, writable))
				]),
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, ['局域网设备']),
					...(devices.length ? devices.map(device => detail(device.ip, deviceLabel(device) +
						(bindings.some(binding => binding.ip === device.ip && binding.mac === device.mac) ? ' · 已绑定' : '')))
						: [E('p', {}, ['暂无已发现的局域网设备。'])])
				]),
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, ['设备绑定']),
					...(data.relay ? [renderRelay(data.relay, writable,
						outlets.find(item => Number(item.relay_listen) === data.relay.listen))] : []),
					...(bindingRows.length ? bindingRows : [E('p', {}, ['当前没有设备绑定。'])]),
					E('h3', {}, ['规则编辑']),
					E('p', {}, ['新增和编辑草稿只修改本页。点击「应用待保存规则」后，路由器才会写入绑定。']),
					...controls
				])
			];
		};
		renderIntoBody(state);
		poll.add(this.updateHomeProxy, 5);
		return E('div', { class: 'cbi-map' }, [E('h2', {}, ['设备出口']),
			E('p', {}, ['建立绑定后，设备的外网流量由路由器优先送入指定的 WG 出口，优先于 HomeProxy 和 LAN → WAN 直连。WG 不可用时外网断开，无自动回退。当前只支持 IPv4 外网转发。']), body]);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
