'use strict';
'require baseclass';

const languageKey = 'bft-local-language';

function language() {
    try {
        const selected = localStorage.getItem(languageKey);
        if (selected === 'en' || selected === 'zh') return selected;
    } catch {}
    return L.env.lang?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

const tr = (en, zh) => language() === 'zh' ? zh : en;

function brand(title, currentPage) {
    const label = tr('Language', '语言');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(icon.namespaceURI, 'path');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.65');
    path.setAttribute('d', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20Z');
    icon.append(path);
    const languageToggle = E('summary', { 'aria-label': label, title: label }, [icon]);
    const options = [['en', 'English'], ['zh', '简体中文']].map(([value, name]) => {
        const selected = language() === value;
        return E('button', {
            type: 'button', lang: value, 'aria-pressed': String(selected),
            click: () => {
                if (selected) {
                    picker.open = false;
                    languageToggle.focus();
                    return;
                }
                try {
                    localStorage.setItem(languageKey, value);
                    location.reload();
                } catch {
                    notify(tr('Could not save the language preference.', '无法保存语言设置。'), 'error');
                }
            }
        }, [name, ...(selected ? [E('span', { 'aria-hidden': 'true' }, ['✓'])] : [])]);
    });
    const picker = E('details', { class: 'bft-language' }, [
        languageToggle, E('div', { class: 'bft-language-options' }, options)
    ]);
    picker.addEventListener('keydown', event => {
        if (event.key === 'Escape' && picker.open) {
            event.preventDefault();
            picker.open = false;
            languageToggle.focus();
        }
    });
    picker.addEventListener('focusout', event => {
        if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
    });
    const pages = [
        ['overview', 'BFT Local'],
        ['subscriptions', tr('Subscriptions', '订阅')],
        ['rulesets', tr('Routing rules', '分流规则')]
    ];
    return E('div', {}, [
        E('div', { class: 'bft-brandbar' }, [
            E('h2', {}, [E('img', { src: L.resource('view/device-egress/logo.svg'), alt: '', width: 38, height: 38 }), title]),
            picker
        ]),
        E('nav', { class: 'bft-view-nav', 'aria-label': 'BFT Local' }, pages.map(([page, name]) =>
            E('a', { href: L.url('admin', 'services', 'device-egress', page),
                'aria-current': page === currentPage ? 'page' : null }, [name])))
    ]);
}

let sequence = 0;
const dialogs = new Set();

const systemTheme = matchMedia('(prefers-color-scheme: dark)');
function updateTheme() {
	const root = document.documentElement;
	// Argon may apply dark.css regardless of the OS preference. Read the
	// host surface after the LuCI theme has loaded to resolve that choice.
	for (const element of [document.body, root]) {
		const rgba = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)?.map(Number);
		if (rgba?.length >= 3 && (rgba[3] ?? 1) > .5) {
			const [red, green, blue] = rgba;
			root.dataset.bftTheme = .2126 * red + .7152 * green + .0722 * blue < 128 ? 'dark' : 'light';
			return;
		}
	}
	root.dataset.bftTheme = systemTheme.matches ? 'dark' : 'light';
}


function open(title, children, options = {}) {
	const origin = options.origin || document.activeElement;
	const id = 'bft-title-' + (++sequence);
	const close = () => {
		if (!dialog.open) return;
		dialog.close();
		dialog.remove();
		dialogs.delete(dialog);
		if (origin?.isConnected) origin.focus({ preventScroll: true });
		options.onClose?.();
	};
	const dismiss = E('button', {
		type: 'button', class: 'bft-x', 'aria-label': tr('Close', '关闭'), click: close
	}, ['×']);
	const dialog = E('dialog', { class: 'bft-ui bft-dialog', 'aria-labelledby': id }, [
		E('div', { class: 'bft-dialog-title' }, [E('h3', { id }, [title]), dismiss]),
		E('div', { class: 'bft-dialog-body' }, children)
	]);
	dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
	dialog.addEventListener('close', () => {
		if (dialogs.delete(dialog)) {
			dialog.remove();
			options.onClose?.();
		}
	}, { once: true });
	let outside = false;
	const backdrop = event => {
		const rect = dialog.getBoundingClientRect();
		return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right ||
			event.clientY < rect.top || event.clientY > rect.bottom);
	};
	dialog.addEventListener('pointerdown', event => { outside = backdrop(event); });
	dialog.addEventListener('pointercancel', () => { outside = false; });
	dialog.addEventListener('click', event => {
		if (outside && backdrop(event)) close();
		outside = false;
	});
	document.body.append(dialog);
	dialogs.add(dialog);
	dialog.showModal();
	(options.focus || dialog.querySelector('input:not([disabled]):not([type=hidden]), select:not([disabled])') || dismiss).focus({ preventScroll: true });
	return close;
}

function confirmAction(title, message, label, danger = true) {
	return new Promise(resolve => {
		const cancel = E('button', { type: 'button', class: 'bft-button', click: () => close() }, [tr('Cancel', '取消')]);
		const accept = E('button', { type: 'button', class: 'bft-button ' + (danger ? 'bft-button-kind-negative' : 'bft-button-kind-positive'),
			click: () => { resolve(true); close(); } }, [label]);
		const close = open(title, [
			E('p', { class: 'bft-warning' }, [message]),
			E('div', { class: 'bft-actions' }, [cancel, accept])
		], { focus: cancel, onClose: () => resolve(false) });
	});
}

function notify(message, level = 'info') {
	const area = document.querySelector('.bft-toasts');
	if (!area) return;
	const notice = E('div', { class: 'bft-toast ' + level, role: level === 'error' ? 'alert' : 'status' }, [
		E('span', {}, [message]),
		E('button', { type: 'button', class: 'bft-x', 'aria-label': tr('Dismiss', '关闭'), click: () => notice.remove() }, ['×'])
	]);
	area.append(notice);
	if (level === 'info') setTimeout(() => notice.remove(), 4200);
}

return baseclass.extend({
	open, confirmAction, notify, tr, brand,
	watchTheme() {
		updateTheme();
		systemTheme.addEventListener('change', updateTheme);
	},
	dispose() {
		systemTheme.removeEventListener('change', updateTheme);
		for (const dialog of [...dialogs].reverse()) dialog.close();
	}
});
