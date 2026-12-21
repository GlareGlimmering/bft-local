'use strict';
'require baseclass';
'require rpc';
'require view.device-egress.widgets-v57 as widgets';

const tr = widgets.tr;
const maxBytes = 2 * 1024 * 1024;
const chunkSize = 24 * 1024;

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'rulesetStatus', reject: true });
const toggleGuard = rpc.declare({ object: 'luci.device-egress', method: 'setHPGuard', params: ['state'], reject: true });
const begin = rpc.declare({ object: 'luci.device-egress', method: 'beginRulesetUpload', reject: true });
const append = rpc.declare({ object: 'luci.device-egress', method: 'appendRulesetUpload',
	params: ['token', 'kind', 'offset', 'data'], reject: true });
const commit = rpc.declare({ object: 'luci.device-egress', method: 'commitRulesetUpload', params: ['token'], reject: true });
const cancel = rpc.declare({ object: 'luci.device-egress', method: 'cancelRulesetUpload', params: ['token'], reject: true });

async function checked(request) {
	const response = await request;
	if (response.result === 'ok') return response;
	const translations = {
		'GeoIP must be a valid SRS file with IP CIDR rules and at least one IPv4 CIDR.': 'GeoIP 文件必须是有效的 SRS，且包含至少一条 IPv4 CIDR 规则。',
		'GeoSite must be a valid SRS file with domain suffix rules.': 'GeoSite 文件必须是有效的 SRS，且包含域名后缀规则。',
		'Could not apply routing rules. The previous rule set was kept.': '无法应用分流规则，原规则集已保留。',
		'The upload expired. Select the files and try again.': '上传已过期，请重新选择文件并重试。'
	};
	throw new Error(response.message && tr(response.message, translations[response.message] || '保存规则集失败，请重试。')
		|| tr('Could not save the rule sets.', '无法保存规则集。'));
}

return baseclass.extend({
	load: readStatus,

	render: function (status) {
		const inputs = {}, details = {};
		const picker = (kind, title, description) => {
			const input = E('input', { type: 'file', accept: '.srs', required: true });
			inputs[kind] = input;
			details[kind] = E('small', { class: 'bft-srs-file' });
			return E('label', { class: 'bft-field bft-file-picker' }, [title, E('small', {}, [description]), details[kind], input]);
		};
		const fields = E('div', { class: 'bft-ruleset-fields' }, [
			picker('geoip', 'GeoIP', tr('IP CIDR rules with IPv4 entries', '包含 IPv4 的 IP CIDR 规则')),
			picker('geosite', 'GeoSite', tr('Domain suffix rules', '域名后缀规则'))
		]);
		const state = E('p', { role: 'status' });
		const writable = L.hasViewPermission();
		const guard = E('div', { class: 'bft-guard-row' });
		const showState = () => {
			const ready = status.state === 'ready' && status.geoip && status.geosite;
			const date = status.saved ? new Date(status.saved * 1000).toLocaleString() : '';
			state.textContent = ready ? tr('Saved on router', '已保存在路由器') + ' · ' + date +
				tr(' · Devices in HP mode: ', ' · HP 模式设备数：') + status.hp_count :
				tr('Upload both files to enable HP routing mode.', '请先上传两份文件，再启用 HP 分流模式。');
			for (const kind of Object.keys(inputs)) {
				const info = status[kind];
				details[kind].textContent = info ? kind + '.srs · ' + info.bytes.toLocaleString() + ' B · SHA256 ' + info.sha256.slice(0, 12) : tr('Not saved', '未保存');
				details[kind].title = info?.sha256 || '';
			}
			const on = status.guard === 'on';
			const missing = status.hp !== 'ready';
            const listen = (status.hp_listen || '').split(/\s+/).filter(Boolean);
            const excluded = (status.lan_devices || '').split(', ').filter(n => n && listen.length && !listen.includes(n));
            const warning = excluded.length ? tr(' · Outside HomeProxy scope: ', ' · 以下接口不在 HomeProxy 监听范围内，未绑定设备可能断网 · ') + excluded.join(', ') : '';
			const label = on ? tr('Turn off', '关闭') : status.guard === 'degraded' ? tr('Repair', '修复') : tr('Turn on', '开启');
			const message = on ? tr('On · Unbound devices must use HomeProxy TUN for internet access.', '已开启 · 监听范围内的未绑定设备仅能经 HomeProxy TUN 访问外网。') :
				status.guard === 'foreign' ? tr('Unmanaged firewall file. Changes blocked.', '检测到非本插件管理的防火墙文件，禁止覆盖。') :
				status.guard === 'degraded' ? tr('Check firewall rules and flow offloading.', '请检查防火墙和流量分载状态。') :
				missing ? tr('HomeProxy TUN is not ready. BFT protection remains active.', 'HomeProxy TUN 未就绪，BFT 自身的防回退仍然生效。') :
				tr('Off · Unbound devices may fall back to WAN.', '已关闭 · 未绑定设备可能回退至 WAN。');
			const button = E('button', { type: 'button', class: 'bft-button bft-button-kind' + (on ? '' : ' bft-button-kind-positive'),
				disabled: (!on && missing) || status.guard === 'foreign' || null,
				click: async () => {
					if (!await widgets.confirmAction('HomeProxy Kill Switch', on ?
						tr('Unbound devices may connect directly to WAN if HomeProxy stops.', '关闭后，HomeProxy 停止时未绑定设备可能直出 WAN。') :
						tr('Unbound devices on the listed interfaces will lose direct WAN access.', '仅阻止监听范围内的未绑定设备直出 WAN。未绑定设备需要 HomeProxy TUN 才能上网。') + warning, label, on)) return;
					button.disabled = true;
					try {
						const result = await toggleGuard(on ? 'off' : 'on');
						status = await readStatus();
						showState();
						if (result.result !== 'ok' || status.guard !== (on ? 'off' : 'on')) throw new Error();
					} catch (_) {
						widgets.notify(tr('Check firewall4, flow offloading and HomeProxy. Reload to verify.', '请检查 firewall4、流量分载和 HomeProxy，刷新确认实际状态。'), 'error');
					} finally { button.disabled = false; }
				}
			}, [label]);
			guard.replaceChildren(E('div', {}, [E('strong', {}, [tr('HomeProxy Kill Switch (optional)', 'HomeProxy 防回退（可选）')]), E('p', {}, [tr('Active BFT bindings always block WAN fallback, even without HomeProxy.', '已接管设备默认禁止回退到 WAN，无需安装 HomeProxy。')]), E('p', {}, [message + warning]), E('p', {}, [tr('Monitored LAN interfaces', '监听的局域网接口') + ' · ' + (status.lan_devices || tr('None', '无'))])]), ...(writable ? [button] : []));
		};
		showState();
		const save = E('button', { type: 'submit', class: 'bft-button bft-button-kind-save', disabled: true },
			[tr('Save rule sets', '保存规则集')]);
		const updateButton = () => {
			save.disabled = !Object.values(inputs).every(input => input.files.length);
		};
		for (const input of Object.values(inputs)) input.addEventListener('change', updateButton);
		const form = E('form', { submit: async event => {
			event.preventDefault();
			if (save.disabled) return;
			const files = Object.entries(inputs).map(([kind, input]) => [kind, input.files[0]]);
			if (files.some(([, file]) => !file || !/\.srs$/i.test(file.name) || !file.size || file.size > maxBytes)) {
				widgets.notify(tr('Choose two nonempty .srs files, up to 2 MiB each.', '请选择两份非空的 .srs 文件，每份不超过 2 MiB。'), 'error');
				return;
			}

			let token;
			save.disabled = true;
			save.setAttribute('aria-busy', 'true');
			Object.values(inputs).forEach(input => { input.disabled = true; });
			try {
				({ token } = await checked(begin()));
				for (const [kind, file] of files) {
					for (let offset = 0; offset < file.size; offset += chunkSize) {
						const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer());
						await checked(append(token, kind, String(offset), btoa(String.fromCharCode(...bytes))));
					}
				}
				await checked(commit(token));
				token = null;
				status = await readStatus();
				if (status.state !== 'ready' || files.some(([kind, file]) => status[kind]?.bytes !== file.size))
					throw new Error(tr('Could not verify saved rule sets. Reload to check.', '无法确认规则集已保存，请刷新检查。'));
				form.reset();
				showState();
				widgets.notify(tr('Routing rules saved.', '分流规则已保存。'));
			} catch (error) {
				widgets.notify(error.message, 'error');
			} finally {
				if (token) void cancel(token).catch(() => {});
				Object.values(inputs).forEach(input => { input.disabled = false; });
				save.removeAttribute('aria-busy');
				updateButton();
			}
		} }, [fields, E('div', { class: 'bft-actions bft-ruleset-actions' }, [E('small', {}, [tr('Replace both files · Up to 2 MiB per file', '同时替换两份文件 · 每份不超过 2 MiB')]), save])]);
		return E('section', { class: 'bft-card bft-rulesets' }, [
			E('h3', {}, [tr('Routing rule sets', '分流规则集')]),
			state, ...(writable ? [form] : []), guard
		]);
	}
});
