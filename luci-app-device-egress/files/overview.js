'use strict';
'require baseclass';
'require rpc';
'require dom';
'require view.device-egress.widgets-v58 as widgets';

const tr = widgets.tr;

const createRoute = rpc.declare({ object: 'luci.device-egress', method: 'createRoute', params: ['name', 'url', 'expected'], reject: true });
const discardNextKey = rpc.declare({ object: 'luci.device-egress', method: 'discardNextKey', params: ['expected'], reject: true });
const fetchRoute = rpc.declare({ object: 'luci.device-egress', method: 'refreshSubscription', params: ['id', 'revision'], reject: true });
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
const switchNode = rpc.declare({
	object: 'luci.device-egress', method: 'switchNode',
	params: ['id', 'revision', 'index', 'outlet', 'owner', 'tunnel', 'current', 'key', 'address', 'port', 'previous', 'identity'], reject: true
});
const prepareTunnelKey = rpc.declare({
	object: 'luci.device-egress', method: 'prepareTunnelKey', params: ['id', 'revision', 'index'], reject: true
});
const initializeTunnel = rpc.declare({
	object: 'luci.device-egress', method: 'initializeTunnel',
	params: ['id', 'revision', 'index', 'key', 'address', 'port', 'tunnel', 'outlet', 'identity'], reject: true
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
		let guideHidden = false;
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
			return [node ? nodeName(node) : tr('Saved route', '已保存线路'), endpoint].filter(Boolean).join(' · ');
		};
		const renderIntoBody = next => {
			const expanded = body.querySelector('.bft-lan')?.open;
			dom.content(body, renderStatus(next));
			if (expanded !== undefined) body.querySelector('.bft-lan').open = expanded;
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
		const copyText = widgets.copyText;
		const renderKeys = (outlet, writable, afterCopy) => {
			const value = outlet.public_key;
			const key = E('span', { class: 'bft-key-mask' }, [
				value ? tr('Public key hidden', '公钥已隐藏') : tr('Public key unavailable', '尚未配置公钥')
			]);
			const copy = E('button', {
				type: 'button', class: 'bft-button bft-button-kind', disabled: !outlet.public_key || null,
				click: async () => {
					try {
						await copyText(copy, value);
						afterCopy?.();
						copy.textContent = tr("Copied", "已复制");
						window.setTimeout(() => { copy.textContent = tr('Copy', '复制'); }, 1500);
					}
					catch (_) {
						widgets.notify([tr('Could not copy the public key.', '无法复制公钥。')].join(''), 'warning');
					}
				}
			}, [tr("Copy", "复制")]);
			const rows = [
				outlet.keyLabel ? E('strong', {}, [outlet.keyLabel]) : E('p', { class: 'bft-key-status' + (outlet.up ? ' is-up' : '') }, [(outlet.up ? tr("Interface up", "接口已启动") : tr("Interface down", "接口未启动")) + tr(" \u00b7 Last handshake: ", " · 最近握手 ") +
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
			const available = devices.filter(device => !device.paused &&
				!bindings.some(binding => binding.ip === device.ip || binding.mac === device.mac));
			const bindingName = name => outletName(outlets.find(item => item.interface === name)) || name;
			const copyIP = ip => E('button', {
				type: 'button', class: 'bft-button bft-button-kind bft-copy-ip', title: tr("Copy ", "复制 ") + ip + '/32',
				click: async event => {
					const button = event.currentTarget;
					const cidr = ip + '/32';
					try {
						await copyText(button, cidr);
						button.textContent = ip + ' ✓';
						window.setTimeout(() => { button.textContent = ip; }, 1500);
					}
					catch (_) {
						widgets.notify(tr('Copy this address: ', '请复制此地址：') + cidr, 'warning');
					}
				}
			}, [ip]);
			const setupNextRoute = () => {
				const expected = data.next_key;
				const name = E('input', { class: 'bft-input', maxlength: 120, required: true, autocomplete: 'off' });
				const url = E('input', { class: 'bft-input', type: 'password', maxlength: 4096, required: true,
					autocomplete: 'new-password', spellcheck: 'false' });
				const error = E('p', { role: 'alert', class: 'bft-alert warning', hidden: true });
				const caption = tr('Confirm', '确认');
				const submit = E('button', { type: 'submit', class: 'bft-button bft-button-kind-positive' }, [caption]);
				let working = false;
				const finish = async (message, level) => {
					close();
					widgets.notify(message, level);
					try { await refresh(); } catch (_) {
						widgets.notify(tr('Reload to see the changes.', '请刷新页面查看变更。'), 'warning');
					}
				};
				const perform = async discard => {
					if (working) return;
					working = true;
					try {
						if (discard && !await widgets.confirmAction(tr('Discard this route?', '放弃新建线路？'),
							tr('The unused Local key will be replaced. If you pasted it into Relay or Exit, replace it there too. Existing routes are unchanged.',
								'确认关闭将轮换这把预留公钥。若已粘贴到 Relay 或 Exit，需要重新复制替换。已有线路不受影响。'),
							tr('Close and rotate', '关闭并轮换'))) return;
						const label = name.value.trim(), link = url.value.trim();
						if (!discard && (!label || !/^(https|hy2|hysteria2):\/\/\S+$/.test(link))) {
							error.textContent = tr('Enter a name and an HTTPS subscription or HY2 URL.', '请填写名称和 HTTPS 订阅链接或 HY2 节点 URL。');
							error.hidden = false;
							return;
						}
						error.hidden = true;
						submit.disabled = name.disabled = url.disabled = true;
						submit.textContent = discard ? tr('Rotating…','正在轮换…') : tr('Saving…','正在保存…');
						const saved = await (discard ? discardNextKey(expected) : createRoute(label, link, expected));
						if (saved.message === 'stale')
							return finish(tr('The key changed. Copy the current key and try again.', '公钥已变更，请重新复制当前公钥。'), 'warning');
						if (saved.result !== 'ok') {
							error.textContent = discard ? tr('Key rotation failed. Try again.', '轮换失败，请重试。') :
								tr('Could not save. Check the URL, TLS settings and router storage.', '保存失败，请检查链接、TLS 设置和路由器存储。');
							error.hidden = false;
							return;
						}
						if (discard) return finish(tr('Unused key replaced.', '预留公钥已轮换。'), 'info');
						if (saved.id) {
							submit.textContent = tr('Fetching nodes…','正在拉取节点…');
							const fetched = await fetchRoute(saved.id, saved.revision).catch(() => null);
							if (fetched?.result !== 'ok') return finish(tr(
								'Subscription and key saved. No nodes available yet. Refresh the subscription later.',
								'订阅和公钥已保存，暂时没有可用节点。请稍后在订阅页刷新。'), 'warning');
						}
						return finish(tr('Saved. Add a device rule to start the route.', '已保存并关联公钥。请添加设备规则启用线路。'), 'info');
					} catch (_) {
						error.textContent = tr('The router did not confirm the change. Check the connection.', '路由器未确认操作，请检查连接。');
						error.hidden = false;
					} finally {
						working = false;
						submit.disabled = name.disabled = url.disabled = false;
						submit.textContent = caption;
					}
				};
				const dismiss = () => perform(true);
				const form = E('form', { submit: e => { e.preventDefault(); void perform(false); } }, [
					E('p', { class: 'bft-hint' }, [tr('Local key copied. Copy the device IPv4 /32 to the peer on Relay or Exit, then paste the link below.',
						'已复制 Local 公钥。请先粘贴到 Relay 或 Exit 的 Peer，再复制设备 IPv4 /32。创建线路后在下方填写链接。')]),
					E('h5', { class: 'bft-editor-section' }, [tr('Unbound devices', '未绑定线路的设备')]),
					E('div', { class: 'bft-route-devices' }, available.length ? available.map(device =>
						E('div', {}, [E('span', {}, [device.name && device.name !== '*' ? device.name : device.mac]),
							E('code', {}, [device.ip + '/32']), E('button', { type: 'button', class: 'bft-button',
								click: async e => {
									const b = e.currentTarget;
									try {
										await copyText(b, device.ip + '/32');
										b.textContent = tr('Copied','已复制');
										setTimeout(() => { b.textContent = tr('Copy IP','复制 IP'); }, 1500);
									} catch (_) { b.textContent = tr('Copy failed','复制失败'); }
								}
							}, [tr('Copy IP','复制 IP')])])) : [tr('No unbound devices. You can still save a route.', '没有未绑定的设备，仍可保存线路。')]),
					E('div', { class: 'bft-fields bft-single' }, [
						E('label', { class: 'bft-field' }, [E('span', {}, [tr('Node name','节点名称')]), name]),
						E('label', { class: 'bft-field' }, [E('span', {}, [tr('Subscription or HY2 URL','订阅链接或 HY2 节点 URL')]), url])
					]), error,
					E('div', { class: 'bft-actions' }, [E('button', { type: 'button', class: 'bft-button', click: dismiss }, [tr('Cancel', '取消')]), submit])
				]);
				const close = widgets.open(tr('Set up the next route', '配置下一条线路'), [form], { onDismiss: dismiss, focus: name });
			};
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
						draft.peer, draft.host, String(draft.port), draft.tunnel, outlet, draft.identity || '');
					if (result.result !== 'ok') throw new Error(result.message);
					draft.route = [node.id, node.index, outlet].join(':');
					draft.outlet = outlet;
					for (const field of sharedFields) delete draft[field];
					await next(outlet);
				} else {
					await saveProfile(draft, choice.outlet, choice.outlet.relay, () => next(draft.outlet));
				}
			};
			const openBinding = (binding) => {
				if (busy)
					return;
				const candidates = binding ? [{ ...binding, source: 'binding' }, ...available] : available;
				const draft = {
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
				const copyLabel = tr('Copy IP', '复制 IP');
				let resetCopy;
				const copyDevice = E('button', {
					type: 'button', class: 'bft-button bft-button-kind', 'aria-live': 'polite',
					click: async () => {
						const ip = selector.value;
						if (!ip) return;
						try {
							await copyText(copyDevice, ip + '/32');
							if (selector.value !== ip) return;
							copyDevice.textContent = tr('Copied', '已复制');
						} catch (_) {
							copyDevice.textContent = tr('Copy failed', '复制失败');
						}
						clearTimeout(resetCopy);
						resetCopy = setTimeout(() => { copyDevice.textContent = copyLabel; }, 1500);
					}
				}, [copyLabel]);
				const updateCopy = () => {
					clearTimeout(resetCopy);
					copyDevice.disabled = !selector.value;
					copyDevice.textContent = copyLabel;
					copyDevice.title = selector.value ? selector.value + '/32' : tr('Select device', '请选择设备');
				};
				selector.addEventListener('change', updateCopy);
				updateCopy();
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
					...choices.map((choice, index) => E('option', { value: choice.key, hidden: !choice.node || null, disabled: !choice.node || null }, [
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
				const identityBox = E('div', { class: 'bft-fields' });
				let generation = 0;
				const prepareIdentity = async choice => {
					const ticket = ++generation;
					delete draft.identity;
					identityBox.hidden = !choice;
					dom.content(identityBox, []);
					if (!choice) return;
					if (!choice.setup) {
						dom.content(identityBox, [
							renderKeys({ public_key: choice.outlet.public_key,
								keyLabel: tr('Existing tunnel · Local public key', '已有隧道 · Local 公钥') }, false),
							E('small', { class: 'bft-hint' }, [tr(
								'Add the device IP /32 to the existing Exit peer for this key.',
								'将设备 IP /32 添加到此公钥对应的已有 Exit Peer。')])
						]);
						return;
					}
					dom.content(identityBox, [E('small', { role: 'status' }, [tr('Preparing Local key…', '正在准备线路公钥…')])]);
					try {
						const node = choice.node;
						const response = await prepareTunnelKey(node.id, node.revision, String(node.index));
						if (ticket !== generation || choice !== selected()) return;
						if (response.result !== 'ok' || !response.message) throw new Error(response.message);
						draft.identity = response.message;
						dom.content(identityBox, [
							renderKeys({ public_key: draft.identity, keyLabel: tr('New tunnel · Local public key', '新隧道 · Local 公钥') }, false),
							E('small', { class: 'bft-hint' }, [tr(
								'Copy this key to the Exit peer for this route. Paste the peer setup below.',
								'将此公钥复制到本线路的 Exit Peer，再将该 Peer 的本地配置粘贴到下方。')])
						]);
					} catch (e) {
						if (ticket !== generation) return;
						dom.content(identityBox, [E('small', { role: 'alert' }, [e.message || tr('Could not prepare key.', '无法准备公钥。')]),
							E('button', { type: 'button', class: 'bft-button bft-button-kind', click: () => prepareIdentity(choice) }, [tr('Retry', '重试')])]);
					}
				};
				const updateProfile = () => {
					const choice = selected();
					prepareIdentity(choice);
					const showSaved = !!binding && choice?.outlet.interface === binding.interface;
					const key = draft.peer ?? (showSaved ? choice.outlet.peer_key : '') ?? '';
					const ipv4 = draft.tunnel ?? (showSaved ? choice.outlet.tunnel_ipv4 : '') ?? '';
					exitSetup.disabled = !choice;
					exitSetup.value = key && ipv4 ? key + ':' + ipv4 : '';
					profile = profileFields(draft, choice, showSaved);
					dom.content(relayFields, [
						E('label', { class: 'bft-field' }, [tr('Local forwarding target', 'Local 转发目标'), profile.target]),
						E('small', { id: 'bft-relay-help', class: 'bft-hint' }, [tr(
							'Look for “Local forwarding target” in Relay.',
							'在 Relay 中寻找「Local 转发目标」等字眼。'
						)])
					]);
					dom.content(exitFields, [
						E('label', { class: 'bft-field' }, [tr('BFT Exit setup', 'BFT Exit 配置'), exitSetup]),
						E('small', { id: 'bft-exit-setup-help', class: 'bft-hint' }, [tr(
							'Copy “BFT Local” for this peer in BFT Exit. For direct Relay egress, copy “BFT Exit configuration” under “Local BFT Exit”.',
							'在 BFT Exit 中复制对应 Peer 的「BFT Local」（若 Relay 直出，则在「本机 BFT Exit」中复制「BFT Exit 配置」）。'
						)])
					]);
				};
				outlet.addEventListener('change', () => {
					draft.route = outlet.value;
					delete draft.identity;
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
					// The edited device may already own this address. Reuse its
					// interface only when no other device depends on it.
					const reuse = conflict && choice?.setup && binding?.interface === conflict.interface &&
						conflict.relay && bindings.filter(item => item.interface === conflict.interface).length === 1;
					if (choice?.setup && !draft.identity) {
						showError(tr('Wait for the Local public key before saving.', '请等待线路公钥生成后再保存。'));
						return;
					}
					const duplicate = config && outlets.find(item => item.interface !== choice?.outlet.interface &&
						item.peer_key === config[1] && item.public_key === choice?.outlet.public_key);
					if (duplicate && !choice?.setup) {
						showError(tr('This route still shares the other route’s Local key. Rotate only this route’s key in Local public keys, then create a separate Exit peer.',
							'此线路仍与另一条线路共用 Local 公钥。请在 Local 公钥区域仅轮换本线路的公钥，再用新公钥创建独立 Exit Peer。'));
						return;
					}
					if (conflict && !reuse) {
						showError(tr(
							'Tunnel IPv4 ' + draft.tunnel + ' is already used by ' + bindingName(conflict.interface) +
							'. For a separate tunnel, assign a different IPv4 on its Exit peer and enter it here.',
							'隧道 IPv4 ' + draft.tunnel + ' 已被 ' + bindingName(conflict.interface) +
							' 占用。请在新 Exit 的 Peer 中修改分配的隧道 IPv4，保存后重新复制 BFT Local 配置。'
						));
						exitSetup.focus();
						return;
					}
					draft.revision = choice?.node?.revision;
					if (choice?.setup && ['peer', 'host', 'port', 'tunnel'].some(field => !draft[field])) {
						showError(tr('Complete the BFT Exit settings for the new tunnel.', '请填写新隧道的 BFT Exit 参数。'));
						return;
					}
					if (!device || !choice || !draft.dns) {
						showError(tr("Select an available device and egress and enter a DNS address.", "请选择可用设备和出站，并填写 DNS。"));
						return;
					}
                    const latest = await readStatus();
                    if (!latest.devices?.some(item => item.ip === device.ip && item.mac === device.mac && !item.paused) ||
                        (binding && !latest.bindings?.some(item => item.ip === binding.ip && item.mac === binding.mac && !item.paused))) {
                        showError(tr('Device access changed. Close this dialog and refresh.', '设备接管范围已变化，请关闭弹窗并刷新。'));
                        return;
                    }
					if (reuse) {
						if (conflict.peer_key !== draft.peer || !await widgets.confirmAction(
							tr('Switch node and Local key?', '切换节点和 Local 公钥？'),
							tr('The tunnel address stays the same. Register the selected node’s Local key on this Exit peer before switching.',
								'隧道地址保持不变。请先在对应 Exit Peer 登记所选节点的 Local 公钥。'),
							tr('Switch node', '切换节点'))) {
							showError(tr('Use a unique tunnel IPv4 for the new peer.', '请为新 Peer 使用独立的隧道 IPv4。'));
							return;
						}
						if (device.ip !== binding.ip || draft.dns !== binding.dns) {
							showError(tr('Save device or DNS changes separately before switching nodes.', '请先单独保存设备或 DNS 变更，再切换节点。'));
							return;
						}
						const node = choice.node;
						return run(control, async () => {
							const result = await switchNode(node.id, node.revision, String(node.index), conflict.interface,
								[binding.ip, binding.mac, binding.dns].join(' '), draft.tunnel, conflict.peer_key,
								draft.peer, draft.host, String(draft.port), conflict.relay.address + ':' + conflict.relay.port, draft.identity);
							if (result.result !== 'ok') throw new Error(result.message);
							close();
							return result;
						}, undefined, failure => showError(failure.message || tr('Could not switch nodes.', '切换节点失败。')));
					}
					if (!binding && data.offload) return;
					if (!choice.setup && sharedFields.some(field => draft[field] !== undefined)) {
						const affected = bindings.filter(item => item.interface === draft.outlet && item.ip !== binding?.ip)
							.map(item => item.ip);
						const confirmation = tr("Apply the new shared BFT Exit settings?", "应用新的 BFT Exit 共享配置？") +
							(affected.length ? tr("\nThis also affects: ", "\n同时影响：") + affected.join(', ') : '');
						if (!await widgets.confirmAction(tr("Shared egress", "共享出站"), confirmation, tr("Save changes", "保存更改"), false))
							return;
					}
					if (!binding && (choice.setup || !sharedFields.some(field => draft[field] !== undefined)) && !await widgets.confirmAction(tr('Bind device?', '绑定设备？'),
						device.ip + tr(' will lose internet access if this route is unavailable.', ' 在该线路不可用时将无法上网。'), tr('Bind', '绑定'), false)) return;
					const current = binding ? [binding.ip, binding.mac, binding.dns, binding.interface].join(' ') : '';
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
				};
				const close = widgets.open(binding ? tr("Edit rule", "编辑规则") : tr("Add rule", "新增规则"), [
					E('h5', { class: 'bft-editor-section' }, ['BFT Local']),
					E('div', { class: 'bft-fields' }, [
						E('div', { class: 'bft-device-picker' }, [
							E('label', { class: 'bft-field' }, [tr('Device', '设备'), selector]), copyDevice
						]),
						E('label', { class: 'bft-field' }, [tr('Node', '节点'), outlet]),
						E('label', { class: 'bft-field' }, [tr('Tunnel DNS', '隧道内 DNS'), dns])
					]),
					...(choices.length ? [
						E('h5', { class: 'bft-editor-section' }, ['BFT Relay']),
						relayFields,
						E('h5', { class: 'bft-editor-section' }, [tr('BFT Exit / built-in Exit', 'BFT Exit / 内置落地')]),
						identityBox, exitFields
					] : [E('p', { class: 'bft-hint' }, [tr('No nodes available. Add one on the Nodes page.', '暂无可用节点，请先到「节点」页添加。')])]),
					error,
					E('div', { class: 'right bft-actions' }, [
						E('button', { type: 'button', class: 'bft-button bft-button-kind', click: () => close() }, [tr("Cancel", "取消")]),
						E('button', { type: 'button', class: 'bft-button bft-button-kind bft-button-kind-positive',
							disabled: !choices.length || data.offload || null, click: save }, [tr("Save", "保存")])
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
			const routeWarning = (binding, outlet) => !binding.policy_ready || !outlet?.up ||
				(binding.routing_mode === 'hp' && (data.hp_status !== 'ready' || data.ruleset_status !== 'ready'));
			const keyState = outlet => {
				const users = bindings.filter(b => b.interface === outlet.interface && !b.paused);
				if (!users.length) return tr('Idle', '空闲');
				return users.some(b => routeWarning(b, outlet)) ? tr('Check route', '异常') : tr('In use', '使用中');
			};
			const statusLine = binding => {
				const outlet = outlets.find(o => o.interface === binding.interface);
				const age = outlet?.handshake ? data.observed_at - outlet.handshake : null;
				const warning = routeWarning(binding, outlet);
				const recent = !warning && age !== null && age >= 0 && age < 180;
				const text = warning ? tr('Check route', '检查线路') : recent ? tr('Recent handshake', '近期握手') :
					age === null ? tr('Awaiting handshake', '等待握手') : tr('Last handshake · ', '上次握手 · ') + new Date(outlet.handshake * 1000).toLocaleString();
				return E('small', { class: 'bft-health' + (warning ? ' warn' : recent ? ' good' : '') }, [text]);
			};
			const bindingTable = E('div', { class: 'bft-bindings', role: 'table', 'aria-label': tr('Device bindings', '设备绑定') }, [
				E('div', { class: 'bft-row bft-table-titles', role: 'row' }, [tr("Local IP", "本地 IP"), tr('Device / MAC', '设备 / MAC'), tr("Egress", "出站"), modeLabel, ...(writable ? [tr("Actions", "操作")] : [])]
					.map(label => E('div', { class: 'bft-th', role: 'columnheader' }, [label]))),
				...bindings.map(binding => E('div', { class: 'bft-row' + (binding.paused ? ' bft-paused' : ''), role: 'row', 'aria-disabled': String(!!binding.paused) }, [
					E('div', { class: 'bft-td', role: 'cell', 'data-title': tr("Local IP", "本地 IP") }, [binding.paused ? binding.ip : copyIP(binding.ip)]),
					E('div', { class: 'bft-td', role: 'cell', 'data-title': 'MAC' }, [bindingDevice(binding.mac)]),
					E('div', { class: 'bft-td', role: 'cell', 'data-title': tr("Egress", "出站") }, [bindingName(binding.interface), binding.paused ? E('small', {}, [binding.lan + tr(" · Paused", " · 已暂停")]) : statusLine(binding)]),
					E('div', { class: 'bft-td', role: 'cell', 'data-title': modeLabel }, [binding.paused ? binding.routing_mode.toUpperCase() : modeSwitch(binding)]),
					...(writable ? [E('div', { class: 'bft-td bft-row-actions', role: 'cell' }, binding.paused ? ['—'] : [
						E('button', { type: 'button', class: 'bft-button bft-button-kind bft-button-kind-edit',
							click: () => openBinding(binding) }, [tr("Edit", "编辑")]),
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
				if (available.length) {
					controls.push(E('button', { type: 'button', class: 'bft-button bft-button-kind',
						click: () => openBinding(null)
					}, [tr("Add rule", "新增规则")]));
				}
				else {
					controls.push(E('p', {}, [tr("No LAN devices available for binding.", "暂无可绑定的局域网设备。")]));
				}
				if (data.offload)
					controls.push(E('p', { class: 'bft-alert warning' }, [tr("Disable software and hardware flow offloading before binding devices.", "绑定前请关闭软件和硬件流量分载。")]));
			}
			return [
				E('div', { class: 'bft-card' }, [
					...(!bindings.length && !guideHidden ? [E('div', { class: 'bft-guide' }, [
						E('strong', {}, [tr('Connect your first device', '连接第一台设备')]),
						E('ol', {}, [
							E('li', {}, [tr('Copy the local key below. Add a peer in BFT Exit with this key and the device IP /32.', '复制下方公钥，用它和设备 IP /32 在 BFT Exit 添加 Peer。')]),
							E('li', {}, [tr('Add a node in Subscriptions. Copy the forwarding target from Relay and the local setup from Exit.', '在订阅中添加节点，从 Relay 复制转发目标，从 Exit 复制本地配置。')]),
							E('li', {}, [tr('Add a rule, then check the handshake and test a new connection.', '添加规则，检查握手并测试实际连接。')])]),
						E('button', { type: 'button', class: 'bft-button bft-button-kind', click: () => { guideHidden = true; renderIntoBody(data); } }, [tr('Dismiss','收起')])
					])] : []),
					E('h3', {}, [tr("Local public keys", "Local 公钥")]),
					...(data.next_key ? [
						renderKeys({ public_key: data.next_key, keyLabel: tr('Next route · Local public key', '下一条线路 · Local 公钥') }, false, writable ? setupNextRoute : null),
						E('p', { class: 'bft-hint' }, [tr(
							'Copy this key to the peer on Relay or Exit first. The next manual node or newly prepared route will use it.',
							'先把公钥复制到 Relay 本机 Exit 或独立 Exit 的 Peer。下一个手动新增的节点或主动准备公钥的线路将使用它。')])
					] : writable && nextEgress && identity?.public_key ? [
						E('button', { type: 'button', class: 'bft-button bft-button-kind',
							click: event => run(event.currentTarget, () => prepareTunnelKey('next', 'next', 'next'))
						}, [tr('Prepare next route key', '提前生成下一条线路公钥')])
					] : []),
					...outlets.filter(item => item.public_key && (item.relay || item.persistent || item.up)).flatMap(item => [
						E('strong', { style: 'display:block;margin-top:14px' }, [item.relay ? bindingName(item.interface) + ' · ' + item.tunnel_ipv4 + ' · ' + keyState(item) : tr('Default', '默认')]),
						...(outlets.some(other => other !== item && other.public_key === item.public_key) ?
							[E('small', { class: 'bft-hint' }, [tr('Legacy shared key. Rotate only when ready to update this Exit peer.',
								'旧线路共用公钥。轮换后需同步更新本线路的 Exit Peer。')])] : []),
						renderKeys(item, writable)
					]),
					...(library.subscriptions || []).flatMap(source => {
						const key = data.pending_keys?.[source.id + '-sub'];
						return key ? [renderKeys({ public_key: key, keyLabel: source.name + tr(' · Reserved for first route', ' · 订阅首条线路预留') }, false)] : [];
					}),
					...nodes.flatMap(node => {
						if (data.pending_keys?.[node.id + '-sub']) return [];
						const ref = node.id + '-' + (node.slot ?? node.index);
						const saved = data.saved_keys?.[ref];
						const value = saved || data.pending_keys?.[ref];
						if (node.outlets?.length) return [];
						if (!value) return writable && nextEgress ? [
							E('button', { type: 'button', class: 'bft-button bft-button-kind',
								click: event => run(event.currentTarget, () => prepareTunnelKey(node.id, node.revision, String(node.index)))
							}, [tr('Prepare key for ', '生成线路公钥 · ') + nodeName(node)])
						] : [];
						const state = saved ? tr(' · Idle', ' · 空闲') : data.unverified_keys?.[ref] ?
							tr(' · Check key against Relay or Exit', ' · 待核对（请比对远端 Peer 中的 Local 公钥）') : tr(' · Pending', ' · 待绑定');
						return [renderKeys({ public_key: value, keyLabel: nodeName(node) + state }, false)];
					}),
					...(!outlets.some(item => item.interface === 'wg_egress' && item.public_key) ? [
						E('p', {}, [tr("Initialize the local WireGuard key first. The private key stays on the router.", "首次使用时，先初始化本机 WireGuard 密钥。私钥保存在路由器上。")]),
						...(writable ? [E('button', { type: 'button', class: 'bft-button bft-button-kind',
							click: event => run(event.currentTarget, initializeLocalKey) }, [tr("Initialize WireGuard", "初始化 WireGuard")])] : [])
					] : []),
					...(!data.relay ? [E('p', {}, [tr("Register the local public key in BFT Exit, then set up the tunnel when adding a device rule.", "将本机公钥添加到 BFT Exit 的 Peer，再在新增设备规则时配置隧道。")])] : [])
				]),
				E('details', { class: 'bft-card bft-lan', open: true }, [
					E('summary', {}, [tr("LAN devices", "局域网设备") + ' · ' + devices.length]),
					...(devices.length ? devices.map(device =>
                        detail(copyIP(device.ip), deviceLabel(device) +
						(bindings.some(binding => binding.ip === device.ip && binding.mac === device.mac) ? tr(" \u00b7 Bound", " · 已绑定") : '')))
						: [E('p', {}, [tr("No LAN devices discovered.", "暂无已发现的局域网设备。")])]),
					E('button', { type: 'button', class: 'bft-button bft-button-kind',
						click: event => run(event.currentTarget, () => null) }, [tr("Refresh devices", "刷新设备")])
				]),
				E('div', { class: 'bft-card' }, [
					E('h3', {}, [tr("Device bindings", "设备绑定")]),
					...(bindings.length ? [E("div", { class: "bft-scroll" }, [bindingTable]), E('p', { class: 'bft-hint' }, [
						tr("HP mode sends GeoSite DNS queries to HomeProxy. All other DNS queries use the assigned BFT tunnel. GeoSite and GeoIP connections use HomeProxy.",
							"HP 模式下，命中 GeoSite 的域名交给 HomeProxy 解析，其余查询走指定 BFT 隧道。命中 GeoSite 或 GeoIP 的连接交给 HomeProxy。")
					])] : [E('p', {}, [tr("No device bindings.", "当前没有设备绑定。")])]),
					E('h3', {}, [tr("Rule editor", "规则编辑")]),
					E('p', {}, [tr("Each new route gets its own Local key. Devices on the same route share it.", "新线路自动生成独立公钥。同一线路上的设备共用该线路的公钥。")]),
					E('p', {class: 'bft-hint'}, [
						'HomeProxy · ' + ({ready: tr('Ready','就绪'), absent: tr('Not installed','未安装'), stopped: tr('Stopped','未运行')}[data.hp_status] || tr('Check handoff','检查交接条件')),
						'  /  ', tr('Routing rules','分流规则'), ' · ', data.ruleset_status === 'ready' ? tr('Ready','就绪') : tr('Upload GeoIP and GeoSite for HP','HP 模式需上传 GeoIP 和 GeoSite')]),
					...controls
				])
			];
		};
		renderIntoBody(state);
		return E('div', {}, [
			E('p', {}, [tr("A bound device uses its assigned WireGuard egress. If it becomes unavailable, external traffic stops. External forwarding currently supports IPv4.", "建立绑定后，设备的外网流量由路由器优先送入指定的 WG 出口，优先于 HomeProxy 和 LAN → WAN 直连。WG 不可用时外网断开，无自动回退。当前只支持 IPv4 外网转发。")]), body]);
	}
});
