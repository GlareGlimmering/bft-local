'use strict';
'require baseclass';
'require rpc';
'require dom';
'require view.device-egress.widgets-v39 as widgets';

const tr = widgets.tr;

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
const setRoutingMode = rpc.declare({
	object: 'luci.device-egress', method: 'setRoutingMode', params: ['ip', 'mode'], reject: true
});
const setPeerKey = rpc.declare({
	object: 'luci.device-egress',
	method: 'setPeerKey',
	params: ['outlet', 'current', 'key'],
	reject: true
});
const setRelayTarget = rpc.declare({
	object: 'luci.device-egress',
	method: 'setRelayTarget',
	params: ['current', 'address', 'port', 'outlet'],
	reject: true
});

const rotateLocalKey = rpc.declare({
	object: 'luci.device-egress',
	method: 'rotateLocalKey',
	params: ['outlet', 'current'],
	reject: true
});
const initializeTunnel = rpc.declare({
	object: 'luci.device-egress', method: 'initializeTunnel',
	params: ['id', 'revision', 'index', 'key', 'address', 'port', 'tunnel', 'outlet'], reject: true
});
const setTunnelAddress = rpc.declare({
	object: 'luci.device-egress', method: 'setTunnelAddress',
	params: ['outlet', 'current', 'tunnel'], reject: true
});
const sharedFields = ['peer', 'host', 'port', 'tunnel'];
const initializeLocalKey = rpc.declare({ object: 'luci.device-egress', method: 'initializeLocalKey', reject: true });

function detail(label, value) {
	return E('div', { class: 'bft-detail' }, [
		E('span', { class: 'bft-detail-label' }, [label]),
		E('div', { class: 'bft-detail-body' }, [value])
	]);
}

function deviceLabel(device) {
	const sources = { dhcp: 'DHCP', neighbor: tr("ARP neighbor", "ARP 邻居"), binding: tr("Saved binding", "已保存绑定") };
	return [device.name === '*' ? '' : device.name, device.mac,
		sources[device.source]].filter(Boolean).join(' · ');
}

return baseclass.extend({
	load: function() {
		return Promise.all([readStatus(), readSubscriptions()]);
	},

	render: function([state, library]) {
		const body = E('div', { class: 'bft-overview' });
		let drafts = [];
		const routingFeedback = new Map();
		const libraryNodes = () => (library.subscriptions || []).flatMap(source =>
			source.nodes.map((node, index) => ({
				...node, source: source.name, id: source.id, revision: source.revision, index
			}))
		);
		const nodeName = node => [node.source !== node.label ? node.source : '', node.label].filter(Boolean).join(' · ');
		const outletName = item => {
			if (!item) return '';
			const endpoint = library.endpoints?.[item.interface];
			const node = libraryNodes().find(node => node.outlets?.includes(item.interface));
			return [node ? nodeName(node) : item.interface, endpoint].filter(Boolean).join(' · ');
		};
		const renderIntoBody = next => {
			const expanded = body.querySelector('.bft-lan')?.open;
			dom.content(body, renderStatus(next));
			if (expanded) body.querySelector('.bft-lan').open = true;
		};
		let busy = false;
		const refresh = async () => {
			const [next, subscriptions] = await Promise.all([readStatus(), readSubscriptions()]);
			library = subscriptions;
			renderIntoBody(next);
		};
		const run = async (button, action, onSuccess, onFailure) => {
			if (busy)
				return;

			busy = true;
			button.disabled = true;
			button.setAttribute('aria-busy', 'true');
			try {
				const result = await action();
				if (result && result.result !== 'ok') {
					const pending = result.result === 'pending';
					const caption = pending ? tr("Binding saved. The assigned route is unavailable.", "已保存绑定，专用路由暂不可用。") : tr("Operation failed.", "操作失败。");
					widgets.notify([caption, ' ', result.message || ''].join(''), pending ? 'warning' : 'error');
				}
				else if (result?.result === 'ok') {
					onSuccess?.();
				}
				await refresh();
			}
			catch (error) {
				if (onFailure)
					onFailure(error);
				else
					widgets.notify([tr("Could not read or update device egress.", "无法读取或更新设备出口。"), ' ', error.message || ''].join(''), 'error');
			}
			finally {
				busy = false;
				button.removeAttribute('aria-busy');
				button.disabled = false;
			}
		};
		const renderKeys = (outlet, writable) => {
			const value = outlet.public_key;
			const key = E('span', { class: 'bft-key-mask' }, [value ?
				tr('Public key hidden', '公钥已隐藏') : tr('Public key unavailable', '尚未配置公钥')]);
			const copy = E('button', {
				type: 'button', class: 'bft-button bft-button-kind', disabled: !outlet.public_key || null,
				click: async () => {
					try {
						if (navigator.clipboard)
							await navigator.clipboard.writeText(value);
						else {
							const buffer = E('textarea', { readonly: true, tabindex: '-1', style: 'position: fixed; opacity: 0; pointer-events: none' }, [value]);
							document.body.append(buffer);
							try {
								buffer.select();
								if (!document.execCommand('copy')) throw new Error();
							}
							finally {
								buffer.remove();
								copy.focus();
							}
						}
						copy.textContent = tr("Copied", "已复制");
						window.setTimeout(() => { copy.textContent = tr('Copy', '复制'); }, 1500);
					}
					catch (_) {
						widgets.notify([tr('Could not copy the public key.', '无法复制公钥。')].join(''), 'warning');
					}
				}
			}, [tr("Copy", "复制")]);
			const rows = [
				E('p', { class: 'bft-key-status' + (outlet.up ? ' is-up' : '') }, [(outlet.up ? tr("Interface up", "接口已启动") : tr("Interface down", "接口未启动")) + tr(" \u00b7 Last handshake: ", " · 最近握手 ") +
					(outlet.handshake ? new Date(outlet.handshake * 1000).toLocaleString() : tr("No record", "无记录"))]),
				E('div', { class: 'bft-public-key' }, [key, copy])
			];
			if (writable && outlet.up && outlet.public_key)
				rows.push(E('button', {
					type: 'button', class: 'bft-button bft-button-kind',
					click: async event => {
						const control = event.currentTarget;
						if (await widgets.confirmAction(tr('Rotate local key?', '轮换本机密钥？'), tr("Rotate the local key now? Devices on this egress will disconnect until BFT Exit uses the new key.", "立即生成并切换本机密钥？该出口上的所有设备会断网，直到 BFT Exit 更新本机公钥。"), tr('Rotate key', '轮换密钥')))
							run(control, () => rotateLocalKey(outlet.interface, outlet.public_key));
					}
				}, [tr("Rotate local public key", "随机生成本机公钥")]));
			return E('div', { class: 'bft-key-panel' }, rows);
		};
		const profileFields = (draft, choice, showSaved) => {
			const outlet = choice?.outlet;
			const relay = outlet?.relay;
			const currentTarget = relay && Number(outlet.relay_listen) === relay.listen
				? relay.address + ':' + relay.port : '';
			const target = E('input', {
				class: 'bft-input', type: 'text', maxlength: 21, spellcheck: 'false',
				autocomplete: 'off',
				'aria-describedby': 'bft-relay-help',
				disabled: !choice || null,
				value: draft.host ? draft.host + ':' + draft.port : showSaved ? currentTarget : ''
			});
			return { target, currentTarget };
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
						await checked(() => setRelayTarget(previous, host, port, outlet.interface),
							() => setRelayTarget(target, relay.address, String(relay.port), outlet.interface));
				}
				if (outlet?.peer_editable && draft.peer !== undefined && draft.peer !== outlet.peer_key)
					await checked(() => setPeerKey(outlet.interface, outlet.peer_key, draft.peer),
						() => setPeerKey(outlet.interface, draft.peer, outlet.peer_key));
				if (draft.tunnel !== undefined)
					await checked(() => setTunnelAddress(outlet.interface, outlet.tunnel_ipv4, draft.tunnel),
						() => setTunnelAddress(outlet.interface, draft.tunnel, outlet.tunnel_ipv4));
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
			const devices = data.devices || [];
			const deviceNames = new Map(devices.filter(device => device.name && device.name !== '*')
				.map(device => [device.mac, device.name]));
			const bindingDevice = mac => {
				const name = deviceNames.get(mac);
				return name ? name + ' (' + mac + ')' : mac;
			};
			const writable = L.hasViewPermission();
			const available = devices.filter(device =>
				!bindings.some(binding => binding.ip === device.ip || binding.mac === device.mac));
			const bindingName = name => outletName(outlets.find(item => item.interface === name)) || name;
			const copyIP = ip => E('button', {
				type: 'button', class: 'bft-button bft-button-kind bft-copy-ip', title: tr("Copy ", "复制 ") + ip + '/32',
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
						widgets.notify(tr('Copy this address: ', '请复制此地址：') + cidr, 'warning');
					}
				}
			}, [ip]);
			const nodes = libraryNodes();
			const identity = outlets.find(item => item.interface === 'wg_egress');
			const nextEgress = outlets.some(item => item.relay || item.up || item.persistent) ? data.next_egress : identity?.interface;
			const prepared = identity?.public_key && nextEgress ? [{ interface: nextEgress }] : [];
			const routeChoices = nodes.flatMap(node => {
				const available = outlets.filter(item => node.outlets?.includes(item.interface));
				return (available.length ? available : prepared).map(item => {
					const key = [node.id, node.index, item.interface].join(':');
					const label = [nodeName(node), node.endpoint].filter(Boolean).join(' · ');
					return { key, label,
						outlet: item, node, setup: !item.relay };
				});
			});
			for (const outlet of outlets.filter(item => (item.up || item.persistent) &&
				!routeChoices.some(choice => !choice.setup && choice.outlet.interface === item.interface))) {
				routeChoices.push({
					key: outlet.interface,
					label: tr('Keep current egress', '保留当前出站'),
					outlet
				});
			}
			const saveRoute = async (draft, next) => {
				const choice = routeChoices.find(item => item.key === draft.route);
				if (!choice || choice.outlet.interface !== draft.outlet)
					throw new Error(tr('The selected node changed. Edit the rule and select it again.', '所选节点已变更，请重新编辑规则。'));
				if (choice.node && choice.node.revision !== draft.revision)
					throw new Error(tr('The selected node changed. Edit the rule and select it again.', '所选节点已变更，请重新编辑规则。'));
				if (choice.setup) {
					const node = choice.node;
					const current = await readStatus();
					const currentOutlets = current.outlets || [];
					const outlet = currentOutlets.some(item => item.relay || item.up || item.persistent) ?
						current.next_egress : currentOutlets.find(item => item.interface === 'wg_egress')?.interface;
					if (!outlet)
						throw new Error(tr('No free WireGuard egress is available.', '没有可用的 WireGuard 出站。'));
					const result = await initializeTunnel(node.id, node.revision, String(node.index),
						draft.peer, draft.host, String(draft.port), draft.tunnel, outlet);
					if (result.result !== 'ok') throw new Error(result.message);
					draft.route = [node.id, node.index, outlet].join(':');
					draft.outlet = outlet;
					for (const field of sharedFields) delete draft[field];
					await next(outlet);
				} else {
					await saveProfile(draft, choice.outlet, choice.outlet.relay, () => next(draft.outlet));
				}
			};
			const openBinding = (original, index, binding) => {
				if (busy)
					return;
				const candidates = binding ? [{ ...binding, source: 'binding' }, ...available] : available;
				const draft = original ? { ...original } : {
					ip: binding?.ip || '', outlet: binding?.interface || '',
					dns: binding?.dns || ''
				};
				const selector = E('select', { class: 'bft-input' }, [
					E('option', { value: '' }, [tr("Select device", "选择设备")]),
					...candidates.map(device => E('option', { value: device.ip }, [
						device.ip + ' · ' + deviceLabel(device)
					]))
				]);
				selector.value = draft.ip;
				const byNode = new Map();
				for (const choice of routeChoices) {
					// A saved route can outlive its subscription entry. Keep it
					// editable without offering its raw interface to other devices.
					if (!choice.node && choice.outlet.interface !== binding?.interface)
						continue;
					const id = choice.node ? [choice.node.id, choice.node.index].join(':') : choice.key;
					if (!byNode.has(id) || choice.outlet.interface === draft.outlet)
						byNode.set(id, choice);
				}
				const choices = [...byNode.values()];
				const labels = new Map();
				for (const { label } of choices)
					labels.set(label, (labels.get(label) || 0) + 1);
				const outlet = E('select', { class: 'bft-input', disabled: !choices.length || null }, [
					E('option', { value: '', disabled: true, hidden: true }, [tr('Choose a node', '请选择节点')]),
					...choices.map((choice, index) => E('option', { value: choice.key }, [
						choice.label + (labels.get(choice.label) > 1 ? ' · #' + (index + 1) : '')
					]))
				]);
				const initial = choices.find(choice => choice.key === draft.route) ||
					choices.find(choice => !choice.setup && choice.outlet.interface === draft.outlet);
				draft.route = initial?.key || '';
				draft.outlet = initial?.outlet.interface || '';
				outlet.value = draft.route;
				const relayFields = E('div', { class: 'bft-fields' });
				const exitFields = E('div', { class: 'bft-fields' });
				let profile;
				const selected = () => routeChoices.find(choice => choice.key === outlet.value);
				const exitSetup = E('input', {
					type: 'password', class: 'bft-input bft-peer-key', maxlength: 64, autocomplete: 'new-password',
					spellcheck: 'false', 'aria-describedby': 'bft-exit-setup-help'
				});
				const updateProfile = () => {
					const choice = selected();
					const showSaved = !!binding && choice?.outlet.interface === binding.interface;
					const key = draft.peer ?? (showSaved ? choice.outlet.peer_key : '') ?? '';
					const ipv4 = draft.tunnel ?? (showSaved ? choice.outlet.tunnel_ipv4 : '') ?? '';
					exitSetup.disabled = !choice;
					exitSetup.value = key && ipv4 ? key + ':' + ipv4 : '';
					profile = profileFields(draft, choice, showSaved);
					dom.content(relayFields, [
						E('label', { class: 'bft-field' }, [tr('Local forwarding target', 'Local 转发目标'), profile.target]),
						E('small', { id: 'bft-relay-help', class: 'bft-hint' }, [tr(
							'In BFT Relay, open Outbound nodes → BFT remote route and copy Local forwarding target as IPv4:port. For a fixed IPv4 route, use its configured destination.',
							'在 BFT Relay 的「出站节点 → BFT 远程线路」复制 Local 转发目标，格式为 IPv4:端口。固定 IPv4 线路可填写该线路的目的地址和端口。'
						)])
					]);
					dom.content(exitFields, [
						E('label', { class: 'bft-field' }, [tr('BFT Exit setup', 'BFT Exit 配置'), exitSetup]),
						E('small', { id: 'bft-exit-setup-help', class: 'bft-hint' }, [tr(
							'Under Setup parameters in BFT Exit, choose this peer and click Copy local setup. The format is public key:tunnel IPv4.',
							'在 BFT Exit 的「部署参数」找到此 Peer，点击「复制本地配置」。格式为公钥:隧道 IPv4。'
						)])
					]);
				};
				outlet.addEventListener('change', () => {
					draft.route = outlet.value;
					draft.outlet = selected()?.outlet.interface || '';
					delete draft.peer;
					delete draft.host;
					delete draft.port;
					delete draft.tunnel;
					updateProfile();
				});
				updateProfile();
				const dns = E('input', { type: 'text', value: draft.dns, class: 'bft-input', maxlength: 15 });
				const error = E('p', { class: 'bft-alert warning', role: 'alert', hidden: true });
				const showError = message => {
					error.textContent = message;
					error.hidden = false;
					error.scrollIntoView({ block: 'nearest' });
				};
				const save = async event => {
					const control = event.currentTarget;
					error.hidden = true;
					const device = candidates.find(candidate => candidate.ip === selector.value);
					draft.ip = selector.value;
					draft.dns = dns.value.trim();
					const choice = selected();
					if (choice && profile) {
						const value = profile.target.value.trim();
						if (value && value !== profile.currentTarget) {
							const parts = /^(\d{1,3}(?:\.\d{1,3}){3}):([1-9]\d{0,4})$/.exec(value);
							if (!parts || parts[1].split('.').some(octet => Number(octet) > 255 ||
								(String(Number(octet)) !== octet)) || Number(parts[2]) > 65535) {
								showError(tr('Enter the Local forwarding target as IPv4:port.', '请输入 IPv4:端口 格式的 Local 转发目标。'));
								profile.target.focus();
								return;
							}
							[, draft.host, draft.port] = parts;
						}
						else {
							delete draft.host;
							delete draft.port;
						}
					}
					const setupValue = exitSetup.value.trim();
					const config = /^([A-Za-z0-9+/]{43}=)\s*:\s*(\d{1,3}(?:\.\d{1,3}){3})(?:\/32)?$/.exec(setupValue);
					if ((setupValue || choice?.setup) &&
						(!config || config[2].split('.').some(octet => Number(octet) > 255 || String(Number(octet)) !== octet))) {
						showError(tr('Paste BFT Exit setup as public key:tunnel IPv4.', '请粘贴公钥:隧道 IPv4 格式的 BFT Exit 配置。'));
						exitSetup.focus();
						return;
					}
					delete draft.peer;
					delete draft.tunnel;
					if (config) {
						if (config[1] !== choice?.outlet.peer_key) draft.peer = config[1];
						if (config[2] !== choice?.outlet.tunnel_ipv4) draft.tunnel = config[2];
					}
					const conflict = draft.tunnel && outlets.find(item =>
						item.interface !== choice?.outlet.interface && item.tunnel_ipv4 === draft.tunnel);
					if (conflict) {
						showError(tr(
							'Tunnel IPv4 ' + draft.tunnel + ' is already used by ' + conflict.interface +
							'. For a separate tunnel, assign a different IPv4 on its Exit peer and enter it here.',
							'隧道 IPv4 ' + draft.tunnel + ' 已被 ' + conflict.interface +
							' 占用。独立隧道需要在对应落地 Peer 分配不同的 IPv4，再填入本表单。'
						));
						exitSetup.focus();
						return;
					}
					draft.revision = choice?.node?.revision;
					if (choice?.setup && ['peer', 'host', 'port', 'tunnel'].some(field => !draft[field])) {
						showError(tr('Complete the BFT Exit settings for the new tunnel.', '请填写新隧道的 BFT Exit 参数。'));
						return;
					}
					if (!device || !choice || !draft.dns ||
						(draft.ip !== binding?.ip && drafts.some(item => item !== original && item.ip === draft.ip))) {
						showError(tr("Select an available device and egress and enter a DNS address.", "请选择可用设备和出站，并填写 DNS。"));
						return;
					}
					if (binding) {
						if (!choice.setup && sharedFields.some(field => draft[field] !== undefined)) {
							const affected = bindings.filter(item => item.interface === draft.outlet && item.ip !== binding.ip)
								.map(item => item.ip);
							const confirmation = tr("Apply the new shared BFT Exit settings?", "应用新的 BFT Exit 共享配置？") +
								(affected.length ? tr("\nThis also affects: ", "\n同时影响：") + affected.join(', ') : '');
							if (!await widgets.confirmAction(tr("Shared egress", "共享出站"), confirmation, tr("Save changes", "保存更改"), false))
								return;
						}
						const current = [binding.ip, binding.mac, binding.dns, binding.interface].join(' ');
						return run(control, async () => {
							let result;
							await saveRoute(draft, async outlet => {
								result = await bindDevice(device.ip, device.mac, draft.dns, outlet, current);
								if (result.result !== 'ok' && result.result !== 'pending')
									throw new Error(result.message);
							});
							close();
							return result;
						}, undefined, failure => showError(failure.message || tr('Could not save this rule.', '无法保存这条规则。')));
					}
					if (original)
						drafts[index] = draft;
					else
						drafts.push(draft);
					close();
					renderIntoBody(data);
				};
				const close = widgets.open(original || binding ? tr("Edit rule", "编辑规则") : tr("Add rule", "新增规则"), [
					E('h5', { class: 'bft-editor-section' }, ['BFT Local']),
					E('div', { class: 'bft-fields' }, [
						E('label', { class: 'bft-field' }, [tr('Device', '设备'), selector]),
						E('label', { class: 'bft-field' }, [tr('Node', '节点'), outlet]),
						E('label', { class: 'bft-field' }, [tr('Tunnel DNS', '隧道内 DNS'), dns])
					]),
					...(choices.length ? [
						E('h5', { class: 'bft-editor-section' }, ['BFT Relay']),
						relayFields,
						E('h5', { class: 'bft-editor-section' }, [tr('BFT Exit / built-in Exit', 'BFT Exit / 内置落地')]),
						exitFields
					] : [E('p', { class: 'bft-hint' }, [tr('No nodes available. Add one on the Nodes page.', '暂无可用节点，请先到「节点」页添加。')])]),
					error,
					E('div', { class: 'right bft-actions' }, [
						E('button', { type: 'button', class: 'bft-button bft-button-kind', click: () => close() }, [tr("Cancel", "取消")]),
						E('button', { type: 'button', class: 'bft-button bft-button-kind bft-button-kind-positive',
							disabled: !choices.length || (binding && data.offload) || null, click: save }, [binding ? tr("Save", "保存") : tr("Save draft", "保存草稿")])
					])
				]);
			};
			const modeLabel = tr("Routing mode", "分流模式");
			const modeSwitch = binding => {
				const current = binding.routing_mode === 'hp' ? 'hp' : 'tun';
				if (!writable)
					return current.toUpperCase();
				const feedback = E('small', { class: 'bft-routing-feedback', role: 'status' }, [
					current === 'hp' && data.hp_status === 'handoff-unavailable' ? tr('BFT handoff unavailable', 'BFT 交接不可用') :
					current === 'hp' && data.ruleset_status === 'missing' ? tr('Routing rules missing', '缺少分流规则集') :
					current === 'hp' && ['absent', 'stopped'].includes(data.hp_status) ? tr('HomeProxy not ready', 'HomeProxy 未就绪') :
						routingFeedback.get(binding.ip) === current ? tr('Enabled', '启用成功') : ''
				]);
				return E('div', { class: 'bft-routing-mode' }, [
					E('div', { class: 'bft-routing-options', role: 'group', 'aria-label': modeLabel + ' · ' + binding.ip },
						['tun', 'hp'].map(mode => E('button', {
							id: 'routing-' + binding.ip + '-' + mode,
							type: 'button', class: 'bft-button bft-button-kind' + (mode === current ? ' bft-button-kind-positive' : ''),
							'aria-pressed': mode === current ? 'true' : 'false',
							disabled: data.offload || null,
							click: async event => {
								if (mode === current || busy)
									return;
								routingFeedback.delete(binding.ip);
								feedback.textContent = tr("Switching…", "切换中…");
								await run(event.currentTarget, async () => {
									const result = await setRoutingMode(binding.ip, mode);
									const messages = {
										'Install and configure HomeProxy before enabling HP mode.': '请先安装并配置 HomeProxy，再启用 HP 模式。',
										'Start HomeProxy before enabling HP mode.': '请先启动 HomeProxy，再启用 HP 模式。',
										'HomeProxy is running, but the BFT handoff is unavailable.': 'HomeProxy 已运行，但 BFT 交接不可用。',
										'Upload GeoIP and GeoSite files on the Routing rules page first.': '请先在「分流规则」页面上传 GeoIP 和 GeoSite 文件。'
									};
									if (messages[result?.message])
										result.message = tr(result.message, messages[result.message]);
									return result;
								},
									() => routingFeedback.set(binding.ip, mode));
								feedback.textContent = '';
								if (document.activeElement === document.body)
									document.getElementById('routing-' + binding.ip + '-' + mode)?.focus();
							}
						}, [mode.toUpperCase()]))),
					feedback
				]);
			};
			const bindingTable = E('div', { class: 'bft-bindings', role: 'table', 'aria-label': tr('Device bindings', '设备绑定') }, [
				E('div', { class: 'bft-row bft-table-titles', role: 'row' }, [tr("Local IP", "本地 IP"), tr('Device / MAC', '设备 / MAC'), tr("Egress", "出站"), modeLabel, ...(writable ? [tr("Actions", "操作")] : [])]
					.map(label => E('div', { class: 'bft-th', role: 'columnheader' }, [label]))),
				...bindings.map(binding => E('div', { class: 'bft-row', role: 'row' }, [
					E('div', { class: 'bft-td', role: 'cell', 'data-title': tr("Local IP", "本地 IP") }, [copyIP(binding.ip)]),
					E('div', { class: 'bft-td', role: 'cell', 'data-title': 'MAC' }, [bindingDevice(binding.mac)]),
					E('div', { class: 'bft-td', role: 'cell', 'data-title': tr("Egress", "出站") }, [bindingName(binding.interface)]),
					E('div', { class: 'bft-td', role: 'cell', 'data-title': modeLabel }, [modeSwitch(binding)]),
					...(writable ? [E('div', { class: 'bft-td bft-row-actions', role: 'cell' }, [
						E('button', { type: 'button', class: 'bft-button bft-button-kind bft-button-kind-edit',
							click: () => openBinding(null, -1, binding) }, [tr("Edit", "编辑")]),
						E('button', { type: 'button', class: 'bft-button bft-button-kind bft-button-kind-negative', click: async event => {
							const control = event.currentTarget;
							if (await widgets.confirmAction(tr('Remove binding?', '删除绑定？'), tr("Removing the binding will return ", "删除绑定后，") + binding.ip + tr(" to normal routing. Continue?", " 将恢复普通路由。继续？"), tr('Remove', '删除')))
								run(control, () => unbindDevice(binding.ip));
						} }, [tr("Delete", "删除")])
					])] : [])
				]))
			]);
			const controls = [];
			if (writable) {
				if (available.length || drafts.length) {
					drafts.forEach((draft, index) => {
						controls.push(detail(draft.ip + '/32', E('div', {}, [
							E('span', {}, [(routeChoices.find(choice => choice.key === draft.route)?.label || bindingName(draft.outlet)) + ' · DNS ' + draft.dns + tr(" \u00b7 Pending ", " · 待应用 ")]),
							E('button', { type: 'button', class: 'bft-button bft-button-kind',
								click: () => openBinding(draft, index) }, [tr("Edit draft", "编辑草稿")]),
							E('button', { type: 'button', class: 'bft-button bft-button-kind', click: () => {
								if (busy)
									return;
								drafts.splice(index, 1);
								renderIntoBody(data);
							} }, [tr("Delete draft", "删除草稿")])
						])));
					});
					controls.push(E('button', {
						type: 'button', class: 'bft-button bft-button-kind',
						disabled: drafts.length >= available.length || null,
						click: () => openBinding(null, -1)
					}, [tr("Add rule", "新增规则")]));
					controls.push(E('button', {
						type: 'button',
						class: 'bft-button bft-button-kind bft-button-kind-positive',
						disabled: data.offload || !drafts.length || !available.length || null,
						click: async event => {
							const control = event.currentTarget;
							const entries = drafts.map(draft => ({
								draft, device: available.find(device => device.ip === draft.ip)
							}));
							if (entries.some(({ draft, device }) => !device || !draft.dns.trim() ||
								!routeChoices.some(choice => choice.key === draft.route && choice.outlet.interface === draft.outlet)) ||
								new Set(entries.map(({ device }) => device.mac)).size !== entries.length) {
								widgets.notify([tr("Choose a different device, an egress and a DNS address for each rule.", "请为每行选择不同的设备、出站，并填写 DNS。")].join(''), 'warning');
								return;
							}
							const setups = entries.filter(({ draft }) => routeChoices.find(choice => choice.key === draft.route)?.setup);
							const newRoutes = new Set(setups.map(({ draft }) => draft.route));
							if (newRoutes.size !== setups.length) {
								widgets.notify([tr('Set up each new egress with one rule, then bind any additional devices.', '每个新出站请先应用一条规则，再绑定其他设备。')].join(''), 'warning');
								return;
							}
							const updates = new Map();
							for (const { draft } of entries) {
								if (newRoutes.has(draft.route))
									continue;
								for (const field of sharedFields) {
									if (draft[field] === undefined)
										continue;
									const changes = updates.get(draft.outlet) || {};
									if (changes[field] !== undefined && changes[field] !== draft[field]) {
										widgets.notify([tr(
											'Rules using the same egress must agree on the shared BFT Exit settings.',
											'使用同一出站的规则必须填写一致的 BFT Exit 共享参数。')].join(''), 'warning');
										return;
									}
									changes[field] = draft[field];
									updates.set(draft.outlet, changes);
								}
							}
							const confirmation = tr("Apply ", "应用 ") + entries.length + tr(" rules? Devices will disconnect if their dedicated egress is unavailable.", " 条规则？设备的专用出站不可用时，该设备将断网。") +
								(updates.size ? tr(" Shared BFT Exit changes affect all devices on the edited egresses.", " 修改 BFT Exit 共享参数会影响这些出站上的所有设备。") : '');
							if (!await widgets.confirmAction(tr('Apply rules', '应用规则'), confirmation, tr('Apply', '应用'), false))
								return;
							run(control, async () => {
								for (const { draft, device } of entries) {
									try {
										const changes = updates.get(draft.outlet);
										await saveRoute(changes ? { ...draft, ...changes } : draft, async outlet => {
											const result = await bindDevice(device.ip, device.mac, draft.dns.trim(), outlet, '');
											if (result.result !== 'ok' && result.result !== 'pending')
												throw new Error(result.message);
											drafts = drafts.filter(item => item !== draft);
											if (result.result === 'pending')
												widgets.notify([device.ip + ' · ' + result.message].join(''), 'warning');
										});
										if (changes) {
											updates.delete(draft.outlet);
											for (const entry of entries.filter(entry => entry.draft.outlet === draft.outlet))
												for (const field of sharedFields) delete entry.draft[field];
										}
									}
									catch (error) {
										widgets.notify([device.ip + ' · ' + error.message].join(''), 'error');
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
					controls.push(E('p', { class: 'bft-alert warning' }, [tr("Disable software and hardware flow offloading before binding devices.", "绑定前请关闭软件和硬件流量分载。")]));
			}
			return [
				E('div', { class: 'bft-card' }, [
					E('h3', {}, [tr("Local public key", "Local 公钥")]),
					...(identity?.public_key ? [renderKeys(identity, writable && outlets.length === 1)] : []),
					...(!outlets.some(item => item.interface === 'wg_egress' && item.public_key) ? [
						E('p', {}, [tr("Initialize the local WireGuard key first. The private key stays on the router.", "首次使用时，先初始化本机 WireGuard 密钥。私钥保存在路由器上。")]),
						...(writable ? [E('button', { type: 'button', class: 'bft-button bft-button-kind',
							click: event => run(event.currentTarget, initializeLocalKey) }, [tr("Initialize WireGuard", "初始化 WireGuard")])] : [])
					] : []),
					...(!data.relay ? [E('p', {}, [tr("Register the local public key in BFT Exit, then set up the tunnel when adding a device rule.", "将本机公钥添加到 BFT Exit 的 Peer，再在新增设备规则时配置隧道。")])] : [])
				]),
				E('details', { class: 'bft-card bft-lan' }, [
					E('summary', {}, [tr("LAN devices", "局域网设备") + ' · ' + devices.length]),
					...(devices.length ? devices.map(device => detail(device.ip, deviceLabel(device) +
						(bindings.some(binding => binding.ip === device.ip && binding.mac === device.mac) ? tr(" \u00b7 Bound", " · 已绑定") : '')))
						: [E('p', {}, [tr("No LAN devices discovered.", "暂无已发现的局域网设备。")])]),
					E('button', { type: 'button', class: 'bft-button bft-button-kind',
						click: event => run(event.currentTarget, () => null) }, [tr("Refresh devices", "刷新设备")])
				]),
				E('div', { class: 'bft-card' }, [
					E('h3', {}, [tr("Device bindings", "设备绑定")]),
					...(bindings.length ? [E("div", { class: "bft-scroll" }, [bindingTable]), E('p', { class: 'bft-hint' }, [
						tr("TUN sends external traffic through WireGuard. HP sends DNS and GeoSite or GeoIP matches to HomeProxy. Other traffic uses WireGuard.",
							"TUN：外网流量走 WireGuard。HP：DNS 和命中 GeoSite 或 GeoIP 的流量交给 HomeProxy，其余走 WireGuard。")
					])] : [E('p', {}, [tr("No device bindings.", "当前没有设备绑定。")])]),
					E('h3', {}, [tr("Rule editor", "规则编辑")]),
					E('p', {}, [tr("Drafts stay on this page until you select Apply pending rules.", "新增和编辑草稿只修改本页。点击「应用待保存规则」后，路由器才会写入绑定。")]),
					...controls
				])
			];
		};
		renderIntoBody(state);
		return E('div', {}, [
			E('p', {}, [tr("A bound device uses its assigned WireGuard egress. If it becomes unavailable, external traffic stops. External forwarding currently supports IPv4.", "建立绑定后，设备的外网流量由路由器优先送入指定的 WG 出口，优先于 HomeProxy 和 LAN → WAN 直连。WG 不可用时外网断开，无自动回退。当前只支持 IPv4 外网转发。")]), body]);
	}
});
