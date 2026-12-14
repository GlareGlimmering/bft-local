'use strict';
'require view';
'require view.device-egress.widgets-v51 as widgets';
'require view.device-egress.overview-v51 as overview';
'require view.device-egress.subscriptions-v51 as subscriptions';
'require view.device-egress.rulesets-v51 as rulesets';

const pages = { overview, subscriptions, rulesets };
const tr = widgets.tr;

return view.extend({
	async load() {
		const css = E('link', { rel: 'stylesheet', href: L.resource('view/device-egress/editor-v51.css') });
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
			E('div', { class: 'bft-toasts' }), brand, content, E("small", { class: "bft-version" }, ["BFT Local · 2.0.1-0.1"])
		]);
	},

	unload() { this.cleanup?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
