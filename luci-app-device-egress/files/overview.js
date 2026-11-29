'use strict';
'require view';
'require rpc';
'require dom';
'require ui';

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'status', reject: true });
const readSubscriptions = rpc.declare({
	object: 'luci.device-egress',
	method: 'subscriptions',
	reject: true
});
const saveSubscription = rpc.declare({
	object: 'luci.device-egress',
	method: 'saveSubscription',
	params: ['id', 'revision', 'name', 'url'],
	reject: true
});
const removeSubscription = rpc.declare({
	object: 'luci.device-egress',
	method: 'removeSubscription',
	params: ['id', 'revision'],
	reject: true
});
const useSubscriptionNode = rpc.declare({
	object: 'luci.device-egress',
	method: 'useSubscriptionNode',
	params: ['id', 'revision', 'index'],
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
		return Promise.all([readStatus(), readSubscriptions()]);
	},

	render: function([state, library]) {
		const body = E('div');
		let drafts = [];
		let stateOutlets = [];
		let relayListen;
		const activeNode = () => (library.subscriptions || []).flatMap(item => item.nodes).find(node => node.active);
		const syncNodeChoices = () => {
			const node = activeNode();
			const choices = stateOutlets.map(item => {
				const name = node && Number(item.relay_listen) === relayListen
					? node.label + ' · ' + item.interface : item.interface;
				return { value: item.interface, label: name + (item.up ? '' : '（未启动）') };
			});
			for (const outlet of body.querySelectorAll('.device-egress-outlet')) {
				const previous = outlet.value || outlet.dataset.initial;
				dom.content(outlet, [
					E('option', { value: '' }, ['选择出站']),
					...choices.map(choice => E('option', { value: choice.value }, [choice.label]))
				]);
				outlet.value = stateOutlets.some(item => item.interface === previous) ? previous : '';
				delete outlet.dataset.initial;
			}
		};
		const renderIntoBody = next => {
			dom.content(body, renderStatus(next));
			syncNodeChoices();
		};
		let busy = false;
		const refresh = async () => {
			const [next, subscriptions] = await Promise.all([readStatus(), readSubscriptions()]);
			library = subscriptions;
			renderIntoBody(next);
		};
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
		const editSubscription = (source) => {
			const name = E('input', { class: 'cbi-input-text', value: source?.name || '', maxlength: 120 });
			const url = E('input', {
				class: 'cbi-input-text', type: 'password', autocomplete: 'off', spellcheck: 'false', maxlength: 4096,
				placeholder: source ? '留空沿用已保存的链接' : 'https://'
			});
			const error = E('p', { class: 'alert-message warning', role: 'alert', hidden: true });
			ui.showModal(source ? '编辑订阅' : '新增订阅', [
				E('div', { class: 'bft-fields' }, [
					E('label', { class: 'bft-field' }, [E('span', {}, ['名称']), name]),
					E('label', { class: 'bft-field' }, [E('span', {}, ['HTTPS 订阅链接']), url])
				]),
				error,
				E('div', { class: 'bft-actions' }, [
					E('button', { type: 'button', class: 'btn cbi-button', click: () => ui.hideModal() }, ['取消']),
					E('button', {
						type: 'button', class: 'btn cbi-button cbi-button-positive',
						click: event => run(event.currentTarget, async () => {
							const result = await saveSubscription(source?.id || '', source?.revision || '',
								name.value.trim(), url.value.trim());
							if (result.result === 'ok')
								ui.hideModal();
							else {
								error.textContent = result.message;
								error.hidden = false;
							}
						})
					}, ['保存并拉取'])
				])
			]);
		};
		const renderSubscriptions = (data, writable) => {
			const subscriptions = library.subscriptions || [];
			const canActivate = library.relay_editable && data.relay &&
				stateOutlets.some(item => Number(item.relay_listen) === relayListen);
			return E('div', { class: 'cbi-section' }, [
				E('h3', {}, ['BFT Local 订阅']),
				E('p', {}, ['拉取后可选择 HY2 节点作为共享转发的中转。更新订阅只刷新节点列表。']),
				...(!canActivate ? [E('p', { class: 'bft-hint' }, ['配置独立的回环 UDP 转发与 WireGuard 出口后，可以启用订阅节点。'])] : []),
				...subscriptions.map(source => detail(source.name, E('div', {}, [
					...source.nodes.map((node, index) => E('div', {}, [
						E('span', {}, [node.label + (node.active && canActivate ? ' · 使用中' : '')]),
						...(writable && canActivate && !node.active ? [E('button', {
							type: 'button', class: 'btn cbi-button',
							click: event => {
								if (window.confirm('使用此节点会重启共享转发，绑定到该出口的设备会短暂断开。继续？'))
									run(event.currentTarget, () => useSubscriptionNode(source.id, source.revision, String(index)));
							}
						}, ['用于当前出站'])] : [])
					])),
					...(writable ? [E('div', {}, [
						E('button', { type: 'button', class: 'btn cbi-button', click: () => editSubscription(source) }, ['编辑']),
						E('button', {
							type: 'button', class: 'btn cbi-button',
							click: event => run(event.currentTarget, () => saveSubscription(source.id, source.revision, source.name, ''))
						}, ['更新节点']),
						E('button', {
							type: 'button', class: 'btn cbi-button cbi-button-negative',
							click: event => {
								if (window.confirm('删除此订阅及缓存节点？当前转发配置会保留。'))
									run(event.currentTarget, () => removeSubscription(source.id, source.revision));
							}
						}, ['删除'])
					])] : [])
				]))),
				...(writable ? [E('button', { type: 'button', class: 'btn cbi-button',
					click: () => editSubscription(null) }, ['新增订阅'])] : [])
			]);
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
		const profileFields = (draft, outlet, relay, writable) => {
			const managed = relay && Number(outlet?.relay_listen) === relay.listen;
			const input = (label, field, initial, enabled, attributes) => E('label', { class: 'bft-field' }, [
				E('span', {}, [label]),
				E('input', {
					class: 'cbi-input-text', value: draft[field] ?? initial ?? '',
					readonly: !(writable && enabled) || null, ...attributes,
					input: event => { draft[field] = event.target.value.trim(); }
				})
			]);
			return [
				input('落地公钥', 'peer', outlet?.peer_key, outlet?.peer_editable, { maxlength: 44, spellcheck: 'false' }),
				input('落地 IPv4', 'host', managed ? relay.address : '', managed, { maxlength: 15 }),
				input('落地 UDP 端口', 'port', managed ? relay.port : '', managed, { type: 'number', min: 1, max: 65535 }),
				...(managed ? [] : [E('small', { class: 'bft-hint' }, [outlet ?
					'这个出站没有关联可管理的本机 UDP 转发。' : '选择出站后载入落地配置。'])])
			];
		};
		const saveProfile = async (draft, outlet, relay, next = async () => {}) => {
			const undo = [];
			const checked = async (operation, restore) => {
				const result = await operation();
				if (result.result !== 'ok')
					throw new Error(result.message);
				undo.unshift(restore);
			};
			try {
				if (relay && Number(outlet?.relay_listen) === relay.listen) {
					const previous = relay.address + ':' + relay.port;
					const host = draft.host ?? relay.address;
					const port = String(draft.port ?? relay.port);
					const target = host + ':' + port;
					if (target !== previous)
						await checked(() => setRelayTarget(previous, host, port),
							() => setRelayTarget(target, relay.address, String(relay.port)));
				}
				if (outlet?.peer_editable && draft.peer !== undefined && draft.peer !== outlet.peer_key)
					await checked(() => setPeerKey(outlet.interface, outlet.peer_key, draft.peer),
						() => setPeerKey(outlet.interface, draft.peer, outlet.peer_key));
				await next();
			}
			catch (error) {
				let failed = false;
				for (const restore of undo) {
					try { failed = (await restore()).result !== 'ok' || failed; }
					catch (_) { failed = true; }
				}
				throw new Error(error.message + (failed ? ' 共享出站未能完整恢复，请检查。' : ''));
			}
		};
		const renderRelay = (relay, writable, outlet) => detail('落地参数', E('div', {}, [
			E('span', {}, [relay.address + ':' + relay.port + ' · ']),
			E('button', { type: 'button', class: 'btn cbi-button', click: () => {
				if (busy)
					return;
				const draft = {};
				ui.showModal('共享出站', [
					E('div', { class: 'bft-fields' }, profileFields(draft, outlet, relay, writable)),
					E('p', { class: 'bft-hint' }, ['变更影响使用此出站的设备，落地地址须与中转配置一致。']),
					E('div', { class: 'bft-actions' }, [
						E('button', { type: 'button', class: 'btn cbi-button', click: () => ui.hideModal() }, ['取消']),
						...(writable ? [E('button', { type: 'button', class: 'btn cbi-button cbi-button-positive',
							click: event => run(event.currentTarget, async () => {
								await saveProfile(draft, outlet, relay);
								ui.hideModal();
							})
						}, ['保存'])] : [])
					])
				]);
			} }, [writable ? '编辑' : '查看'])
		]));
		const renderStatus = data => {
			const bindings = data.bindings || [];
			const outlets = data.outlets || [];
			stateOutlets = outlets;
			relayListen = data.relay?.listen;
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
						const draft = original ? { ...original } : { ip: '', outlet: outlets.length === 1 ? outlets[0].interface : '', dns: '1.1.1.1' };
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
						const profile = E('div', { class: 'bft-fields' });
						const updateProfile = () => {
							const selected = outlets.find(item => item.interface === draft.outlet);
							dom.content(profile, profileFields(draft, selected, data.relay, true));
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
						const dialog = E('dialog', { class: 'bft-editor', 'aria-labelledby': 'device-egress-editor-title' });
						dom.content(dialog, [
							E('h3', { id: 'device-egress-editor-title' }, [original ? '编辑规则' : '新增规则']),
							E('div', { class: 'bft-fields' }, [
								E('label', { class: 'bft-field' }, [E('span', {}, ['设备']), selector]),
								E('label', { class: 'bft-field' }, [E('span', {}, ['出站']), outlet]),
								E('label', { class: 'bft-field' }, [E('span', {}, ['隧道内 DNS']), dns])
							]),
							E('h4', {}, ['落地参数']),
							profile,
							error,
							E('div', { class: 'bft-actions' }, [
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
							])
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
										await saveProfile(draft, selected, data.relay, async () => {
											const result = await bindDevice(device.ip, device.mac, draft.dns.trim(), draft.outlet);
											if (result.result !== 'ok' && result.result !== 'pending')
												throw new Error(result.message);
											drafts = drafts.filter(item => item !== draft);
											if (result.result === 'pending')
												ui.addNotification(null, E('p', {}, [device.ip + ' · ' + result.message]), 'warning');
										});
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
					detail('共享出站中转', activeNode()?.label || '现有独立转发配置'),
					E('button', { type: 'button', class: 'btn cbi-button', click: event => run(event.currentTarget, () => null) }, ['刷新'])
				]),
				renderSubscriptions(data, writable),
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
		const asset = name => L.resource('view/device-egress/' + name);
		const favicon = E('link', { rel: 'icon', type: 'image/svg+xml', href: asset('favicon.svg') });
		document.head.append(favicon);
		this.removeFavicon = () => favicon.remove();
		return E('div', { class: 'cbi-map' }, [
			E('link', { rel: 'stylesheet', href: asset('editor-v12.css') }),
			E('h2', { class: 'bft-brand' }, [E('img', { src: asset('logo.svg'), alt: '', width: 38, height: 38 }), 'BFT Local · 设备出口']),
			E('p', {}, ['建立绑定后，设备的外网流量由路由器优先送入指定的 WG 出口，优先于 HomeProxy 和 LAN → WAN 直连。WG 不可用时外网断开，无自动回退。当前只支持 IPv4 外网转发。']), body]);
	},

	unload: function() { this.removeFavicon?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
