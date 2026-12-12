'use strict';
'require view';
'require view.device-egress.widgets-v39 as widgets';
'require view.device-egress.overview-v41 as overview';
'require view.device-egress.subscriptions-v39 as subscriptions';
'require view.device-egress.rulesets-v39 as rulesets';

const pages = { overview, subscriptions, rulesets };
const tr = widgets.tr;

return view.extend({
	render() {
		const asset = name => L.resource('view/device-egress/' + name);
		const brand = widgets.brand('BFT Exit', '');
		const content = E('div', { class: 'bft-page-content' });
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
		};
		onLocationChange();

		return E('div', { class: 'bft-main bft-ui bft-page' }, [
			E('link', { rel: 'stylesheet', href: asset('editor-v40.css') }),
			E('div', { class: 'bft-toasts' }), brand, content
		]);
	},

	unload() { this.cleanup?.(); },
	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
