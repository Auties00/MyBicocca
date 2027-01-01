// A desktop browser with no browser: the session WebdriverIO would give and the DevTools address behind it, answered by a
// small model of the browser's windows. What the device asks of either is written down in order (`log`), so that a test
// can hold that order. The device itself, its page calls, settings, input and windows are the real ones.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { WebSocketServer } from 'ws';
import { internals, type DesktopTarget, type LaunchOptions } from '../device.ts';
import { DOCUMENT, FIREFOX_FRAME, LEAVING, ARRIVED, ORIGIN, PLACE, POLL, RELOAD, START } from '../scripts.ts';

interface Window {
	url: string;
	rect: { x: number; y: number; width: number; height: number };
	/** Counts its documents: each has an id of its own. */
	document: number;
}

/** A page call over BiDi and over DevTools (calls.ts): a body applied to its name and arguments. */
const CALLED = /\.apply\(null, (.*)\)\);\n\}$/;
const EVALUATED = /^\(function \(\) \{\n([\s\S]*)\n\}\)\.apply\(null, (.*)\)$/;

/** A function of the page that gives no answer. */
const NEVER = Symbol('never');

/** What the page's own bundle answers, by name. */
const PAGE: Record<string, unknown> = {
	seek: 'found',
	never: NEVER,
	target: { rect: { x: 100, y: 200, width: 80, height: 40 }, viewport: { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 } },
	sinceScroll: null,
	pressArm: 'armed',
	pressSeen: { doc: 'armed', down: 'button', up: 'button', click: 'button', held: 0, stillFor: 9999 }
};

/** How high the browser's own bars are, and the screen. */
const BARS = 80;
const SCREEN = [1920, 1080, 1920, 1040, 0, 0];

const SCRIPTS: [string, string][] = [
	[PLACE, 'PLACE'],
	[RELOAD, 'RELOAD'],
	[DOCUMENT, 'DOCUMENT'],
	[LEAVING, 'LEAVING'],
	[ARRIVED, 'ARRIVED'],
	[ORIGIN, 'ORIGIN'],
	[START, 'START'],
	[POLL, 'POLL'],
	[FIREFOX_FRAME, 'FIREFOX_FRAME']
];
/** A script by its name in scripts.ts, or its first words. */
const named = (script: string) => SCRIPTS.find(([text]) => text === script)?.[1] ?? script.trim().split('\n')[0]!.slice(0, 60);

/** Arguments as the log has them: what differs from run to run by a word. */
const said = (args: unknown[]) =>
	args
		.map((arg) => JSON.stringify(arg) ?? 'undefined')
		.join(', ')
		.replace(/\bci\d+\b/g, 'ci#');

export interface StandIn {
	device: InstanceType<typeof internals.Desktop>;
	/** Every call to the driver and over DevTools, in order; `>` before those over DevTools. */
	log: string[];
	/** Writes a line of its own between the calls. */
	mark(text: string): void;
	/** Has the page open a window at its next press. */
	opensAtPress(url: string): void;
	/** Has a window come once the device has looked at those there are: an installed app's, asked of the browser itself. */
	opensLater(url: string): void;
	/** The browser dies: every command fails until the next session. */
	dies(): void;
	/** Opens a dialog over the page, for WebDriver's commands to find. */
	dialog(text: string): void;
	/** Opens a window nobody asked for. */
	popup(url: string): void;
	close(): Promise<void>;
}

export async function standIn(target: DesktopTarget, options: Partial<LaunchOptions> & { bidi?: boolean; startsOn?: string }): Promise<StandIn> {
	const { bidi = false, startsOn = 'about:blank', ...launch } = options;
	const log: string[] = [];
	const windows = new Map<string, Window>();
	let count = 0;
	let current = '';
	let atPress: string | undefined;
	let later: string | undefined;
	let dead = false;
	let dialog: string | undefined;
	const open = (url: string) => {
		const handle = `W${++count}`;
		windows.set(handle, { url, rect: { x: 10, y: 10, width: 1000, height: 700 }, document: 1 });
		return handle;
	};
	const shown = () => {
		const window = windows.get(current);
		if (!window) throw Object.assign(Error(`no such window: ${current}`), { name: 'no such window' });
		return window;
	};
	const go = (window: Window, url: string) => {
		window.url = url;
		window.document++;
	};

	/** One of the page's functions, called however this browser calls them. */
	const answer = (name: string) => (name === 'url' ? shown().url : (PAGE[name] ?? null));

	const script = (text: string, args: unknown[]): unknown => {
		const window = shown();
		const id = `${current}-${window.document}`;
		if (text === PLACE) return ['complete', window.url];
		if (text === ORIGIN) return id;
		if (text === RELOAD) return window.document++, id;
		if (text === DOCUMENT) return [id, 'complete'];
		if (text === LEAVING) return window.document++, id;
		if (text === ARRIVED) return [id, 'complete', false];
		if (text === START) return jobs.set(String(args[3]), answer(String(args[0]))), { started: true, origin: id };
		if (text === POLL && args[1] !== id) return { moved: true };
		if (text === POLL) return jobs.get(String(args[0])) === NEVER ? { pending: true } : { value: jobs.get(String(args[0])) ?? null };
		if (text.startsWith('return [innerWidth')) return [window.rect.width, window.rect.height - (launch.headless ? 0 : BARS), 1, ...SCREEN];
		if (text.startsWith('return document.hasFocus')) return true;
		if (text === 'return 1') return 1;
		return 0;
	};
	const jobs = new Map<string, unknown>();

	/** DevTools' answer to a command, whichever way it came. */
	const devtools = (method: string, params: { url?: string; targetId?: string; expression?: string }, through: string): unknown => {
		if (method === 'Page.navigate') return go(windows.get(through)!, params.url!), {};
		if (method === 'Target.createTarget') return { targetId: open(params.url!) };
		if (method === 'Target.closeTarget') return windows.delete(params.targetId!), {};
		if (method === 'Emulation.getScreenInfos') return { screenInfos: [{ left: 0, top: 0, width: 1920, height: 1080, availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 }] };
		if (method === 'Runtime.evaluate') {
			const [, body = '', values = '[]'] = EVALUATED.exec(params.expression ?? '') ?? [];
			if (body === ORIGIN) return { result: { value: `${through}-${windows.get(through)!.document}` } };
			if (body) return { result: { value: { value: answer((JSON.parse(values) as [string])[0]) } } };
			return { result: { value: true } };
		}
		return {};
	};
	/** A command as the log has it: a page call by its function and arguments. */
	const command = (method: string, params: { expression?: string }) => {
		const [, body = '', values = '[]'] = EVALUATED.exec(params.expression ?? '') ?? [];
		if (body === ORIGIN) return 'page ORIGIN';
		if (body) {
			const [name, args] = JSON.parse(values) as [string, unknown[]];
			return `page ${name}(${said(args)})`;
		}
		return `${method} ${said([params])}`;
	};

	const http = createServer((_, response) => {
		const { port } = http.address() as AddressInfo;
		response.setHeader('Content-Type', 'application/json');
		response.end(JSON.stringify([...windows].map(([id, { url }]) => ({ id, type: 'page', url, webSocketDebuggerUrl: `ws://localhost:${port}/${id}` }))));
	});
	const sockets = new WebSocketServer({ server: http });
	sockets.on('connection', (socket, request) => {
		const through = request.url!.slice(1);
		socket.on('message', (data: Buffer) => {
			const { id, method, params } = JSON.parse(data.toString()) as { id: number; method: string; params: { expression?: string } };
			log.push(`> ${through} ${command(method, params)}`);
			if (command(method, params).startsWith('page never(')) return;
			socket.send(JSON.stringify({ id, result: devtools(method, params, through) }));
		});
	});
	await new Promise<void>((listening) => http.listen(0, '127.0.0.1', listening));

	const press = () => {
		if (atPress !== undefined) open(atPress);
		atPress = undefined;
	};
	const methods: Record<string, (...args: never[]) => unknown> = {
		getWindowHandle: () => current,
		getWindowHandles: () => {
			const handles = [...windows.keys()];
			if (later !== undefined) open(later);
			later = undefined;
			return handles;
		},
		switchToWindow: (handle: string) => void ((current = handle), shown()),
		createWindow: () => ({ handle: open('about:blank'), type: 'tab' }),
		closeWindow: () => void (windows.delete(current), (current = '')),
		getWindowRect: () => shown().rect,
		setWindowRect: (x: number | null, y: number | null, width: number, height: number) => {
			const { rect } = shown();
			return Object.assign(rect, { x: x ?? rect.x, y: y ?? rect.y, width, height });
		},
		navigateTo: (url: string) => go(shown(), url),
		getUrl: () => shown().url,
		getTitle: () => 'A title',
		back: () => undefined,
		forward: () => undefined,
		refresh: () => void shown().document++,
		executeScript: (text: string, args: unknown[]) => script(text, args),
		sendCommandAndGetResult: (method: string, params: object) => devtools(method, params, current),
		performActions: press,
		releaseActions: () => undefined,
		findElements: () => [{ 'element-6066-11e4-a52e-4f735466cecf': 'field' }],
		elementSendKeys: () => undefined,
		elementClick: press,
		switchToFrame: () => undefined,
		switchToParentFrame: () => undefined,
		getAlertText: () => dialog ?? Promise.reject(Object.assign(Error('no such alert'), { name: 'no such alert' })),
		dismissAlert: () => void (dialog = undefined),
		getTimeouts: () => ({ pageLoad: 60_000 }),
		setTimeout: () => undefined,
		setTimeouts: () => undefined,
		setMozContext: () => undefined,
		// Of the whole window, as Safari's is.
		takeScreenshot: () => PNG.sync.write(new PNG({ width: shown().rect.width + 20, height: shown().rect.height })).toString('base64'),
		printPage: () => Buffer.from('%PDF').toString('base64'),
		// How far the device is with stopping as the session is ended: its own connections closed, the browser no longer
		// taken for running, the calls still in its pages told.
		deleteSession: async () => {
			// Longer than the pause between two questions to a classic driver's job (calls.ts).
			await delay(400);
			for (const until = Date.now() + 1000; sockets.clients.size && Date.now() < until; ) await delay(20);
			let running = 'yes';
			try {
				device.live();
			} catch (error) {
				running = (error as Error).message;
			}
			log.push(`-- meanwhile: DevTools connections open: ${sockets.clients.size}; still running: ${running}`);
		},
		...(bidi && {
			sessionSubscribe: () => undefined,
			scriptGetRealms: () => ({ realms: [{ realm: `${current}-${shown().document}` }] }),
			scriptCallFunction: ({ functionDeclaration }: { functionDeclaration: string }) => {
				const [, values = '[]'] = CALLED.exec(functionDeclaration) ?? [];
				if ((JSON.parse(values) as [string])[0] === 'never') return new Promise(() => {});
				return { type: 'success', result: { type: 'string', value: JSON.stringify({ value: answer((JSON.parse(values) as [string])[0]) }) } };
			},
			browsingContextTraverseHistory: () => void shown().document++,
			browsingContextSetViewport: () => undefined,
			browsingContextCaptureScreenshot: () => ({ data: Buffer.from('a picture').toString('base64') }),
			emulationSetMediaFeaturesOverride: () => undefined,
			emulationSetTimezoneOverride: () => undefined
		})
	};
	/** A call as the log has it: a script by its name, a page call by its function. */
	const line = (method: string, args: unknown[]) => {
		// A page call as a job, without the time it is given: what is left of it is the machine's.
		if (method === 'executeScript' && args[0] === START) {
			const [name, given] = args[1] as [string, unknown[]];
			return `page ${name}(${said(given)}), as a job`;
		}
		if (method === 'executeScript') return `executeScript ${named(String(args[0]))} (${said(args[1] as unknown[])})`;
		if (method === 'scriptCallFunction') {
			const { functionDeclaration, target } = args[0] as { functionDeclaration: string; target: object };
			const [, values = '[]'] = CALLED.exec(functionDeclaration) ?? [];
			const [name, given] = JSON.parse(values) as [string, unknown[]];
			return `page ${name}(${said(given)}) in ${JSON.stringify(target)}`;
		}
		return `${method}(${said(args)})`;
	};
	const session = () => {
		dead = false;
		windows.clear();
		current = open(startsOn);
		const { port } = http.address() as AddressInfo;
		const fixed = { isBidi: bidi, capabilities: { browserVersion: '1.0', 'goog:chromeOptions': { debuggerAddress: `localhost:${port}` } }, on: () => undefined } as Record<string, unknown>;
		return new Proxy(fixed, {
			get(own, key) {
				if (typeof key === 'symbol' || key in own) return own[key as string];
				const method = methods[key];
				return (
					method &&
					(async (...args: never[]) => {
						log.push(line(key, args));
						if (dead) throw Object.assign(Error('chrome not reachable'), { name: 'unknown error' });
						return (await method(...args)) as unknown;
					})
				);
			}
		}) as unknown as WebdriverIO.Browser;
	};

	const device = new internals.Desktop(target, { blank: 'http://127.0.0.1/blank', cacheDir: 'no-cache', ...launch });
	device.running.connect = async () => {
		log.push('a session');
		return session();
	};
	device.running.ownDriver = async () => (device.engine === 'safari' ? { port: 0, stop: async () => void log.push('the driver ended') } : undefined);
	return {
		device,
		log,
		mark: (text) => void log.push(`-- ${text}`),
		opensAtPress: (url) => void (atPress = url),
		opensLater: (url) => void (later = url),
		dies: () => void (dead = true),
		dialog: (text) => void (dialog = text),
		popup: (url) => void open(url),
		async close() {
			await device.close();
			for (const socket of sockets.clients) socket.terminate();
			sockets.close();
			await new Promise((closed) => http.close(closed));
		}
	};
}
