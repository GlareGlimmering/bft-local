'use strict';
'require view';
'require rpc';
'require dom';
'require ui';

const tr = (english, chinese) => L.env.lang?.toLowerCase().startsWith('zh') ? chinese : english;

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'status', reject: true });
const readSubscriptions = rpc.declare({
	object: 'luci.device-egress',
	method: 'subscriptions',
	reject: true
});
const bindDevice = rpc.declare({
	object: 'luci.device-egress',
	method: 'bind',
	params: ['ip', 'mac', 'dns', 'outlet', 'current'],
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
const initializeLocalKey = rpc.declare({ object: 'luci.device-egress', method: 'initializeLocalKey', reject: true });

function detail(label, value) {
	return E('div', { class: 'cbi-value' }, [
		E('span', { class: 'cbi-value-title' }, [label]),
		E('div', { class: 'cbi-value-field' }, [value])
	]);
}

function deviceLabel(device) {
	const sources = { dhcp: 'DHCP', neighbor: tr("ARP neighbor", "ARP 邻居"), binding: tr("Saved binding", "已保存绑定") };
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
		const outletName = item => {
			const node = activeNode();
			if (item && Number(item.relay_listen) === relayListen)
				return (node?.label && !/^(hysteria2?|hy2)$/i.test(node.label) ? node.label : library.relay_name) || item.interface;
			return item?.interface;
		};
		const outletChoices = () => {
			return [
				E('option', { value: '' }, [tr("Select egress", "选择出站")]),
				...stateOutlets.map(item => {
					const name = outletName(item);
					return E('option', { value: item.interface }, [name + (item.up ? '' : tr(" (stopped)", "（未启动）"))]);
				})
			];
		};
		const renderIntoBody = next => {
			dom.content(body, renderStatus(next));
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
					const caption = pending ? tr("Binding saved. The assigned route is unavailable.", "已保存绑定，专用路由暂不可用。") : tr("Operation failed.", "操作失败。");
					ui.addNotification(null, E('p', {}, [caption, ' ', result.message || '']), pending ? 'warning' : 'error');
				}
				await refresh();
			}
			catch (error) {
				ui.addNotification(null, E('p', {}, [tr("Could not read or update device egress.", "无法读取或更新设备出口。"), ' ', error.message || '']), 'error');
			}
			finally {
				busy = false;
				button.disabled = false;
			}
		};
		const renderKeys = (outlet, writable) => {
			const key = E('input', { type: 'text', class: 'cbi-input-text',
				value: outlet.public_key || '', placeholder: tr("Public key unavailable", "尚未配置公钥"), readonly: true, spellcheck: 'false',
				'aria-label': tr("Local WireGuard public key", "本机 WireGuard 公钥") });
			const copy = E('button', {
				type: 'button', class: 'btn cbi-button', disabled: !outlet.public_key || null,
				click: async () => {
					try {
						if (navigator.clipboard)
							await navigator.clipboard.writeText(key.value);
						else {
							key.focus();
							key.select();
							if (!document.execCommand('copy'))
								throw new Error();
							copy.focus();
						}
						copy.textContent = tr("Copied", "已复制");
					}
					catch (_) {
						key.focus();
						key.select();
						ui.addNotification(null, E('p', {}, [tr("Public key selected. Copy it manually.", "公钥已选中，请手动复制。")]), 'warning');
					}
				}
			}, [tr("Copy", "复制")]);
			const rows = [
				E('p', {}, [(outlet.up ? tr("Interface up", "接口已启动") : tr("Interface down", "接口未启动")) + tr(" \u00b7 Last handshake: ", " · 最近握手 ") +
					(outlet.handshake ? new Date(outlet.handshake * 1000).toLocaleString() : tr("No record", "无记录"))]),
				E('div', { class: 'bft-public-key' }, [key, copy])
			];
			if (writable && outlet.up && outlet.public_key)
				rows.push(E('button', {
					type: 'button', class: 'btn cbi-button',
					click: event => {
						if (window.confirm(tr("Rotate the local key now? Devices on this egress will disconnect until BFT Exit uses the new key.", "立即生成并切换本机密钥？该出口上的所有设备会断网，直到 BFT Exit 更新本机公钥。")))
							run(event.currentTarget, () => rotateLocalKey(outlet.interface, outlet.public_key));
					}
				}, [tr("Rotate local public key", "随机生成本机公钥")]));
			return detail(outlet.interface, E('div', {}, rows));
		};
		const profileFields = (draft, outlet, relay, writable, existing) => {
			const managed = relay && Number(outlet?.relay_listen) === relay.listen;
			const input = (label, field, initial, attributes) => E('label', { class: 'bft-field' }, [
				E('span', {}, [label]),
				E('input', {
					class: 'cbi-input-text', value: draft[field] ?? (existing ? initial : '') ?? '',
					autocomplete: 'off',
					...(writable && outlet ? {} : { readonly: true }), ...attributes,
					input: event => {
						const value = event.target.value.trim();
						if (value)
							draft[field] = value;
						else
							delete draft[field];
					}
				})
			]);
			return [
				input(tr("BFT Exit public key", "BFT Exit 公钥"), 'peer', outlet?.peer_key, { maxlength: 44, spellcheck: 'false' }),
				input('BFT Exit IPv4', 'host', managed ? relay.address : '', { maxlength: 15 }),
				input(tr("BFT Exit UDP port", "BFT Exit UDP 端口"), 'port', managed ? relay.port : '', { type: 'number', min: 1, max: 65535 }),
				E('small', { class: 'bft-hint' }, [!outlet ? tr("Select an egress first.", "请先选择出站。") :
					!managed || !outlet.peer_editable ? tr("You can enter these values now. Applying them requires local UDP forwarding and a running single-peer WireGuard interface.", "可以先填写参数。应用地址和端口前需配置本机 UDP 转发，应用公钥前需启动单对端 WireGuard 接口。") :
					tr("Leave blank to reuse this egress's current BFT Exit settings.", "留空沿用所选出站当前的 BFT Exit 配置。")])
			];
		};
		const saveProfile = async (draft, outlet, relay, next = async () => {}) => {
			if (draft.peer !== undefined && !outlet?.peer_editable)
				throw new Error(tr("Start a single-peer WireGuard interface using local UDP forwarding before applying the BFT Exit public key.", "请先启动通过本机 UDP 转发的单对端 WireGuard 接口，再应用 BFT Exit 公钥。"));
			if ((draft.host !== undefined || draft.port !== undefined) &&
				(!relay || Number(outlet?.relay_listen) !== relay.listen))
				throw new Error(tr("Set up local UDP forwarding before applying the BFT Exit address and port.", "请先为此出站配置本机 UDP 转发，再应用 BFT Exit 地址和端口。"));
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
				throw new Error(error.message + (failed ? tr(" Could not fully restore the shared egress.", " 共享出站未能完整恢复，请检查。") : ''));
			}
		};
		const renderStatus = data => {
			const bindings = data.bindings || [];
			const outlets = data.outlets || [];
			stateOutlets = outlets;
			relayListen = data.relay?.listen;
			const devices = data.devices || [];
			const writable = L.hasViewPermission();
			const available = devices.filter(device =>
				!bindings.some(binding => binding.ip === device.ip || binding.mac === device.mac));
			const bindingName = name => outletName(outlets.find(item => item.interface === name)) || name;
			const copyIP = ip => E('button', {
				type: 'button', class: 'btn cbi-button', title: tr("Copy ", "复制 ") + ip + '/32',
				click: async event => {
					const button = event.currentTarget;
					const cidr = ip + '/32';
					try {
						if (navigator.clipboard) {
							await navigator.clipboard.writeText(cidr);
						}
						else {
							const input = E('textarea', { readonly: true }, [cidr]);
							button.after(input);
							try {
								input.select();
								if (!document.execCommand('copy'))
									throw new Error();
							}
							finally {
								input.remove();
								button.focus();
							}
						}
						button.textContent = ip + ' ✓';
						window.setTimeout(() => { button.textContent = ip; }, 1500);
					}
					catch (_) {
						window.prompt(tr("Copy source IPv4 CIDR", "请复制源 IPv4 CIDR"), cidr);
					}
				}
			}, [ip]);
			const openBinding = (original, index, binding) => {
				if (busy)
					return;
				const candidates = binding ? [{ ...binding, source: 'binding' }, ...available] : available;
				const draft = original ? { ...original } : {
					ip: binding?.ip || '', outlet: binding?.interface || '',
					dns: binding?.dns || '1.1.1.1'
				};
				const selector = E('select', { class: 'cbi-input-select' }, [
					E('option', { value: '' }, [tr("Select device", "选择设备")]),
					...candidates.map(device => E('option', { value: device.ip }, [
						device.ip + ' · ' + deviceLabel(device)
					]))
				]);
				selector.value = draft.ip;
				const outlet = E('select', { class: 'cbi-input-select' }, outletChoices());
				outlet.value = draft.outlet;
				const profile = E('div', { class: 'bft-fields' });
				const selectedOutlet = () => outlets.find(item => item.interface === draft.outlet);
				const updateProfile = () => dom.content(profile, profileFields(draft, selectedOutlet(), data.relay, true, !!binding));
				outlet.addEventListener('change', () => {
					draft.outlet = outlet.value;
					delete draft.peer;
					delete draft.host;
					delete draft.port;
					updateProfile();
				});
				updateProfile();
				const dns = E('input', { type: 'text', value: draft.dns, class: 'cbi-input-text', maxlength: 15 });
				const error = E('p', { class: 'alert-message warning', role: 'alert', hidden: true });
				const save = event => {
					const device = candidates.find(candidate => candidate.ip === selector.value);
					draft.ip = selector.value;
					draft.dns = dns.value.trim();
					if (!device || !outlet.value || !draft.dns ||
						(draft.ip !== binding?.ip && drafts.some(item => item !== original && item.ip === draft.ip))) {
						error.textContent = tr("Select an available device and egress and enter a DNS address.", "请选择可用设备和出站，并填写 DNS。");
						error.hidden = false;
						return;
					}
					if (binding) {
						if (['peer', 'host', 'port'].some(field => draft[field] !== undefined) &&
							!window.confirm(tr("Devices on this egress share the BFT Exit settings. Apply the new shared settings?", "BFT Exit 参数由使用此出站的设备共享。保存后会更新共享配置，继续吗？")))
							return;
						const current = [binding.ip, binding.mac, binding.dns, binding.interface].join(' ');
						run(event.currentTarget, async () => {
							let result;
							await saveProfile(draft, selectedOutlet(), data.relay, async () => {
								result = await bindDevice(device.ip, device.mac, draft.dns, draft.outlet, current);
								if (result.result !== 'ok' && result.result !== 'pending')
									throw new Error(result.message);
							});
							ui.hideModal();
							return result;
						});
						return;
					}
					if (original)
						drafts[index] = draft;
					else
						drafts.push(draft);
					ui.hideModal();
					renderIntoBody(data);
				};
				ui.showModal(original || binding ? tr("Edit rule", "编辑规则") : tr("Add rule", "新增规则"), [
					E('div', { class: 'bft-fields' }, [
						E('label', { class: 'bft-field' }, [E('span', {}, [tr("Device", "设备")]), selector]),
						E('label', { class: 'bft-field' }, [E('span', {}, [tr("Egress", "出站")]), outlet]),
						E('label', { class: 'bft-field' }, [E('span', {}, [tr("Tunnel DNS", "隧道内 DNS")]), dns])
					]),
					E('h5', { class: 'bft-editor-section' }, [tr("BFT Exit settings", "BFT Exit 参数")]),
					profile,
					error,
					E('div', { class: 'right bft-actions' }, [
						E('button', { type: 'button', class: 'btn cbi-button', click: () => ui.hideModal() }, [tr("Cancel", "取消")]),
						E('button', { type: 'button', class: 'btn cbi-button cbi-button-positive',
							disabled: binding && data.offload || null, click: save }, [binding ? tr("Save", "保存") : tr("Save draft", "保存草稿")])
					])
				], 'bft-modal');
			};
			const bindingTable = E('div', { class: 'table cbi-section-table' }, [
				E('div', { class: 'tr table-titles' }, [tr("Local IP", "本地 IP"), 'MAC', tr("Egress", "出站"), ...(writable ? [tr("Actions", "操作")] : [])]
					.map(label => E('div', { class: 'th' }, [label]))),
				...bindings.map(binding => E('div', { class: 'tr' }, [
					E('div', { class: 'td', 'data-title': tr("Local IP", "本地 IP") }, [copyIP(binding.ip)]),
					E('div', { class: 'td', 'data-title': 'MAC' }, [binding.mac]),
					E('div', { class: 'td', 'data-title': tr("Egress", "出站") }, [bindingName(binding.interface)]),
					...(writable ? [E('div', { class: 'td cbi-section-actions' }, [
						E('button', { type: 'button', class: 'btn cbi-button cbi-button-edit',
							click: () => openBinding(null, -1, binding) }, [tr("Edit", "编辑")]),
						E('button', { type: 'button', class: 'btn cbi-button cbi-button-negative', click: event => {
							if (window.confirm(tr("Removing the binding will return ", "删除绑定后，") + binding.ip + tr(" to normal routing. Continue?", " 将恢复普通路由。继续？")))
								run(event.currentTarget, () => unbindDevice(binding.ip));
						} }, [tr("Delete", "删除")])
					])] : [])
				]))
			]);
			const controls = [];
			if (writable) {
				if (available.length || drafts.length) {
					drafts.forEach((draft, index) => {
						controls.push(detail(draft.ip + '/32', E('div', {}, [
							E('span', {}, [draft.outlet + ' · DNS ' + draft.dns + tr(" \u00b7 Pending ", " · 待应用 ")]),
							E('button', { type: 'button', class: 'btn cbi-button',
								click: () => openBinding(draft, index) }, [tr("Edit draft", "编辑草稿")]),
							E('button', { type: 'button', class: 'btn cbi-button', click: () => {
								if (busy)
									return;
								drafts.splice(index, 1);
								renderIntoBody(data);
							} }, [tr("Delete draft", "删除草稿")])
						])));
					});
					controls.push(E('button', {
						type: 'button', class: 'btn cbi-button',
						disabled: drafts.length >= available.length || null,
						click: () => openBinding(null, -1)
					}, [tr("Add rule", "新增规则")]));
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
								ui.addNotification(null, E('p', {}, [tr("Choose a different device, an egress and a DNS address for each rule.", "请为每行选择不同的设备、出站，并填写 DNS。")]), 'warning');
								return;
							}
							if (!window.confirm(tr("Apply ", "应用 ") + entries.length + tr(" rules? Devices will disconnect if their dedicated egress is unavailable.", " 条规则？设备的专用出站不可用时，该设备将断网。")))
								return;

							const hasEndpointEdit = entries.some(({ draft }) => ['peer', 'host', 'port'].some(field => draft[field] !== undefined));
							if (hasEndpointEdit && (entries.length !== 1 ||
								!window.confirm(tr("Changing shared BFT Exit settings affects every binding on this egress. Apply this rule separately?", "BFT Exit 配置属于共享出站，会影响该出口上所有绑定。不同时提交其他规则。继续？")))) {
								if (entries.length !== 1)
									ui.addNotification(null, E('p', {}, [tr("Apply a rule changing shared BFT Exit settings on its own.", "修改共享 BFT Exit 配置时，请单独应用一条规则。")]), 'warning');
								return;
							}
							run(event.currentTarget, async () => {
								for (const { draft, device } of entries) {
									try {
										const selected = outlets.find(item => item.interface === draft.outlet);
										await saveProfile(draft, selected, data.relay, async () => {
											const result = await bindDevice(device.ip, device.mac, draft.dns.trim(), draft.outlet, '');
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
					}, [tr("Apply pending rules", "应用待保存规则")]));
				}
				else {
					controls.push(E('p', {}, [tr("No LAN devices available for binding.", "暂无可绑定的局域网设备。")]));
				}
				if (data.offload)
					controls.push(E('p', { class: 'alert-message warning' }, [tr("Disable software and hardware flow offloading before binding devices.", "绑定前请关闭软件和硬件流量分载。")]));
			}
			return [
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, [tr("Local WireGuard public key", "本机 WireGuard 公钥")]),
					...outlets.map(item => renderKeys(item, writable)),
					...(!outlets.some(item => item.interface === 'wg_egress' && item.public_key) ? [
						E('p', {}, [tr("Initialize the local WireGuard key first. The private key stays on the router.", "首次使用时，先初始化本机 WireGuard 密钥。私钥保存在路由器上。")]),
						...(writable ? [E('button', { type: 'button', class: 'btn cbi-button',
							click: event => run(event.currentTarget, initializeLocalKey) }, [tr("Initialize WireGuard", "初始化 WireGuard")])] : [])
					] : []),
					...(!data.relay ? [E('p', {}, [tr("Register the local public key in BFT Exit, then set up the tunnel from a subscription node.", "将本机公钥添加到 BFT Exit 的 Peer，再配置 WireGuard 接口和本机 UDP 转发。")])] : [])
				]),
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, [tr("LAN devices", "局域网设备")]),
					...(devices.length ? devices.map(device => detail(device.ip, deviceLabel(device) +
						(bindings.some(binding => binding.ip === device.ip && binding.mac === device.mac) ? tr(" \u00b7 Bound", " · 已绑定") : '')))
						: [E('p', {}, [tr("No LAN devices discovered.", "暂无已发现的局域网设备。")])]),
					E('button', { type: 'button', class: 'btn cbi-button',
						click: event => run(event.currentTarget, () => null) }, [tr("Refresh devices", "刷新设备")])
				]),
				E('div', { class: 'cbi-section' }, [
					E('h3', {}, [tr("Device bindings", "设备绑定")]),
					...(bindings.length ? [bindingTable] : [E('p', {}, [tr("No device bindings.", "当前没有设备绑定。")])]),
					E('h3', {}, [tr("Rule editor", "规则编辑")]),
					E('p', {}, [tr("Drafts stay on this page until you select Apply pending rules.", "新增和编辑草稿只修改本页。点击「应用待保存规则」后，路由器才会写入绑定。")]),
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
			E('link', { rel: 'stylesheet', href: asset('editor-v24.css') }),
			E('h2', { class: 'bft-brand' }, [E('img', { src: asset('logo.svg'), alt: '', width: 38, height: 38 }), 'BFT Exit']),
			E('p', {}, [tr("A bound device uses its assigned WireGuard egress. If it becomes unavailable, external traffic stops. External forwarding currently supports IPv4.", "建立绑定后，设备的外网流量由路由器优先送入指定的 WG 出口，优先于 HomeProxy 和 LAN → WAN 直连。WG 不可用时外网断开，无自动回退。当前只支持 IPv4 外网转发。")]), body]);
	},

	unload: function() { this.removeFavicon?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
