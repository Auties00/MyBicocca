// Served only by the loopback test server. No source code is evaluated over the socket.
import { inspectPage } from './checks.js';
import { paint, erase } from './markers.js';

const socket = window === window.top && new WebSocket('ws://' + location.host + '/__ci');
const query = (selector) => document.querySelector(selector);
const commands = {
	url: () => location.href,
	frame: () =>
		new Promise((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
		),
	inspectPage: (selector) => ({
		...inspectPage(selector),
		scroll: scrollY,
		title: document.title,
		landscape: screen.orientation?.type?.startsWith('landscape') ?? screen.width > screen.height,
		layoutWidth: innerWidth,
		layoutHeight: innerHeight
	}),
	exists: (selector) => !!query(selector),
	destination: (selector) => query(selector)?.pathname,
	center: (selector) => query(selector).scrollIntoView({ block: 'center' }),
	blur: () => document.activeElement.blur(),
	paint,
	erase,
	go: (href) => {
		setTimeout(() => location.replace(href), 0);
	}
};
if (socket)
	socket.onmessage = async ({ data }) => {
		const { id, action, arg } = JSON.parse(data);
		try {
			if (!Object.prototype.hasOwnProperty.call(commands, action)) throw Error('Unknown action');
			const value = await commands[action](arg);
			socket.send(JSON.stringify({ id, value }));
		} catch (e) {
			socket.send(JSON.stringify({ id, error: String(e) }));
		}
	};
