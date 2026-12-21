'use strict';
'require view';
'require rpc';
'require view.device-egress.widgets-v57 as widgets';
'require view.device-egress.overview-v57 as overview';
'require view.device-egress.subscriptions-v57 as subscriptions';
'require view.device-egress.rulesets-v57 as rulesets';
'require view.device-egress.access-v57 as access';

const check = rpc.declare({ object: 'luci.device-egress', method: 'preflight', reject: true });
const pages = { overview, subscriptions, rulesets, access };
const tr = widgets.tr;

return view.extend({
	async load() {
		const css = E('link', { rel: 'stylesheet', href: L.resource('view/device-egress/editor-v57.css') });
		this.style = css;
		await new Promise((resolve, reject) => {
			css.onload = resolve;
			css.onerror = () => {
				css.remove();
				reject(new Error(tr('Could not load BFT styles. Reload this page.', '未能加载 BFT 样式，请重新加载页面。')));
			};
			document.head.append(css);
		});
	},

	render() {
		const asset = name => L.resource('view/device-egress/' + name);
		const version = E('small', { class: 'bft-version' }, ['BFT Local']);
		const brand = widgets.brand('BFT Local', '');
		const content = E('div', { class: 'bft-page-content' }, [E('p', { role: 'status' }, [tr('Loading…', '正在加载…')])]);
		const links = [...brand.querySelectorAll('nav a')];
		const destinations = new Map(Object.keys(pages).map((page, index) => [links[index].pathname, page]));
		let revision = 0;
		let activePage;


		const show = async (page, href) => {
			const attempt = ++revision;
			content.setAttribute('aria-busy', 'true');
			content.inert = true;
			try {
				const env = await check();
                if (attempt !== revision) return;
                if (env.version) version.textContent = 'BFT Local · ' + env.version;
                if (env.offload) {
                    content.replaceChildren(E('section', { class: 'bft-card bft-rulesets' }, [
                        E('h3', {}, [tr('Disable flow offloading first', '请先关闭流量分载')]),
                        E('p', {}, [tr('In Network → Firewall, disable software and hardware flow offloading, then save and apply. This can reduce WAN throughput.', '请前往网络 → 防火墙，关闭软件和硬件流量分载并保存应用。关闭后可能降低 WAN 吞吐量。')]),
                        E('a', { class: 'bft-button', href: L.url('admin','network','firewall') }, [tr('Firewall settings', '防火墙设置')]),
                        E('button', { type: 'button', class: 'bft-button', click: () => location.reload() }, [tr('Check again', '重新检查')])
                    ]));
                    return;
                }
                const data = await pages[page].load();
				if (attempt !== revision) return;
				const pane = pages[page].render(data);
				if (href) history.pushState(null, '', href);
				content.replaceChildren(pane);
				content.scrollTop = 0;
				activePage = page;
				for (const link of links) {
					if (destinations.get(link.pathname) === page) link.setAttribute('aria-current', 'page');
					else link.removeAttribute('aria-current');
				}
			} catch (_) {
				if (attempt !== revision) return;
				const message = tr('Could not load this page. Try again.', '无法载入此页面，请重试。');
				if (activePage) widgets.notify(message, 'error');
				else content.replaceChildren(E('p', { role: 'alert' }, [message]));
			} finally {
				if (attempt === revision) {
					content.removeAttribute('aria-busy');
					content.inert = false;
				}
			}
		};
		for (const link of links) {
			link.addEventListener('click', event => {
				if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				const page = destinations.get(link.pathname);
				if (page !== activePage || content.inert) void show(page, page === activePage ? null : link.href);
			});
		}
		const onLocationChange = () => void show(destinations.get(location.pathname) || 'overview');
		window.addEventListener('popstate', onLocationChange);
		widgets.watchTheme();
		const favicon = E('link', { rel: 'icon', type: 'image/svg+xml', href: asset('favicon.svg') });
		document.head.append(favicon);
		this.cleanup = () => {
			revision++;
			window.removeEventListener('popstate', onLocationChange);
			widgets.dispose();
			favicon.remove();
			this.style?.remove();
		};
		onLocationChange();

		return E('div', { class: 'bft-main bft-ui bft-page' }, [
			E('div', { class: 'bft-toasts' }), brand, content, version
		]);
	},

	unload() { this.cleanup?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
