// Served only by the loopback test server. No source code is evaluated over the socket.
import { inspectPage } from './checks.ts';
import { paint, erase } from './markers.ts';
import { auditPage } from './audit.ts';
import * as page from './page.ts';

const socket = window === window.top && new WebSocket('ws://' + location.host + '/__ci');
const query = (selector: string) => document.querySelector(selector);
const top = () =>
	page.layer() === 'dialog' ? [...document.querySelectorAll('dialog[open]')].pop() : undefined;
const commands = {
	...page,
	auditPage,
	url: () => location.href,
	frame: () =>
		new Promise((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
		),
	inspectPage: (selector?: string) => ({
		...inspectPage(selector),
		scroll: scrollY,
		title: document.title,
		landscape: screen.orientation?.type?.startsWith('landscape') ?? screen.width > screen.height,
		layoutWidth: innerWidth,
		layoutHeight: innerHeight
	}),
	exists: (selector: string) => !!query(selector),
	destination: (selector: string) => (query(selector) as HTMLAnchorElement | null)?.pathname,
	trace: () => ({ trace: window.__ciTrace, inputs: window.__ciInputs }),
	controlled: () => !!navigator.serviceWorker?.controller,
	// The control nearest the bottom of the top layer: the one a browser bar would cover.
	lowest: () => {
		document.querySelector('[data-ci-lowest]')?.removeAttribute('data-ci-lowest');
		const root = top();
		const controls = [
			...(root?.querySelectorAll<HTMLElement & { disabled?: boolean }>('button, a[href]') ?? [])
		].filter((e) => {
			const r = e.getBoundingClientRect();
			const bottom = (visualViewport?.offsetTop ?? 0) + (visualViewport?.height ?? innerHeight);
			return !e.disabled && r.width > 24 && r.height > 24 && r.top > 0 && r.bottom <= bottom;
		});
		controls.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
		controls[0]?.setAttribute('data-ci-lowest', '');
		return controls.length ? '[data-ci-lowest]' : null;
	},
	closer: () => {
		document.querySelector('[data-ci-closer]')?.removeAttribute('data-ci-closer');
		const button = [...(top()?.querySelectorAll('button') ?? [])].find((e) =>
			/^(chiudi|annulla|close|cancel)/i.test((e.getAttribute('aria-label') ?? e.textContent).trim())
		);
		button?.setAttribute('data-ci-closer', '');
		return !!button;
	},
	center: (selector: string) => query(selector)!.scrollIntoView({ block: 'center' }),
	paint,
	erase,
	go: (href: string) => {
		setTimeout(() => location.replace(href), 0);
	}
};
if (socket)
	socket.onmessage = async ({ data }) => {
		// Whatever the command takes, as the test sent it.
		const { id, action, arg }: { id: number; action: keyof typeof commands; arg: never } =
			JSON.parse(data);
		try {
			if (!Object.prototype.hasOwnProperty.call(commands, action)) throw Error('Unknown action');
			const value = await commands[action](arg);
			socket.send(JSON.stringify({ id, value }));
		} catch (e) {
			socket.send(JSON.stringify({ id, error: String(e) }));
		}
	};
