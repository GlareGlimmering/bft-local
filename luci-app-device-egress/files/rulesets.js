'use strict';
'require baseclass';
'require rpc';
'require view.device-egress.widgets-v39 as widgets';

const tr = widgets.tr;
const maxBytes = 2 * 1024 * 1024;
const chunkSize = 24 * 1024;

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'rulesetStatus', reject: true });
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
		const inputs = {};
		const picker = (kind, title, description) => {
			const input = E('input', { type: 'file', accept: '.srs', required: true });
			inputs[kind] = input;
			return E('label', { class: 'bft-field bft-file-picker' }, [title, E('small', {}, [description]), input]);
		};
		const fields = E('div', { class: 'bft-ruleset-fields' }, [
			picker('geoip', 'GeoIP', tr('IP CIDR rules with IPv4 entries', '包含 IPv4 的 IP CIDR 规则')),
			picker('geosite', 'GeoSite', tr('Domain suffix rules', '域名后缀规则'))
		]);
		const state = E('p', { role: 'status' });
		const showState = () => {
			state.textContent = status.state === 'ready' ? tr('Both rule sets are active.', '两份规则集均已生效。')
				: tr('Upload both files to enable HP routing mode.', '请先上传两份文件，再启用 HP 分流模式。');
		};
		showState();
		const writable = L.hasViewPermission();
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
				form.reset();
				status = { state: 'ready' };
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
		} }, [fields, E('div', { class: 'bft-actions bft-ruleset-actions' }, [E('small', {}, [tr('Up to 2 MiB per file', '每份文件不超过 2 MiB')]), save])]);
		return E('section', { class: 'bft-card bft-rulesets' }, [
			E('h3', {}, [tr('Routing rule sets', '分流规则集')]),
			state, ...(writable ? [form] : [])
		]);
	}
});
