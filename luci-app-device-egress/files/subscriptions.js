'use strict';
'require view';
'require rpc';
'require dom';
'require ui';

const readStatus = rpc.declare({ object: 'luci.device-egress', method: 'status', reject: true });
const readNodes = rpc.declare({ object: 'luci.device-egress', method: 'subscriptions', reject: true });
const readSettings = rpc.declare({ object: 'luci.device-egress', method: 'subscriptionSettings', reject: true });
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
	return Promise.all([readStatus(), readNodes(), L.hasViewPermission() ? readSettings() : null]);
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

		const updateView = () => {
			const [status, library, settings] = page;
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
				E('strong', {}, [source.name]),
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

			dom.content(body, [
				...(settings ? [E('section', { class: 'cbi-section' }, [
					E('h3', {}, ['订阅设置']),
					...sources.map(renderSource),
					...(draft?.id === '' ? [renderEditor()] : []),
					E('div', { class: 'bft-subscription-controls' }, [
						button('新增订阅', () => {
							draft = { id: '', revision: '', name: '', url: '' };
							updateView();
						}, 'add', !!draft),
						button('更新全部订阅', () => settled(() => updateSources(sources)), 'apply', !!draft || !sources.length)
					])
				])] : []),
				E('section', { class: 'cbi-section' }, [
					E('h3', {}, ['订阅节点']),
					...(groups.some(source => source.nodes.length) ? groups.filter(source => source.nodes.length).map(source =>
						E('div', { class: 'bft-subscription-row' }, [
							E('strong', {}, [source.name]),
							...source.nodes.map((node, index) => E('div', { class: 'bft-subscription-node' }, [
								E('span', {}, [node.label]),
								...(canSwitch && node.active ? [E('span', {}, ['使用中'])] : []),
								...(settings && canSwitch && !node.active ? [
									button('用于当前出站', () => chooseNode(source, index), null, !!draft)
								] : [])
							]))
						])
					) : [E('p', {}, ['暂无订阅节点。保存链接后，点击「更新」拉取。'])]),
					...(!canSwitch && groups.some(source => source.nodes.length) ?
						[E('p', {}, ['配置独立 UDP 转发和 WireGuard 出口后，即可选用订阅节点。'])] : [])
				])
			]);
		};

		updateView();
		const asset = name => L.resource('view/device-egress/' + name);
		const favicon = E('link', { rel: 'icon', type: 'image/svg+xml', href: asset('favicon.svg') });
		document.head.append(favicon);
		this.removeFavicon = () => favicon.remove();
		return E('div', { class: 'cbi-map' }, [
			E('link', { rel: 'stylesheet', href: asset('editor-v14.css') }),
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
