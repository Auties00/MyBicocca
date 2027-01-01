// An iOS device with no simulator: the session Appium would give, simctl and the Mac's own commands, answered by a small
// model of one browser with one page. What the device asks of any of them is written down in order (`log`), so that a test
// can hold that order. The device itself, its marks, its keyboard, its bars and its settings are the real ones.
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os, { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Simctl } from 'node-simctl';
import { PNG } from 'pngjs';
import { bodySize } from '../../../config/iosText.ts';
import { MARKERS } from '../../../page/contract.ts';
import type { DeviceInfo } from '../../device.ts';
import { internals } from '../device.ts';
import { Token } from '../lease.ts';
import * as scripts from '../scripts.ts';
import type { IosTarget } from '../versions.ts';

const BLANK = 'http://127.0.0.1:4000/__ci/blank';
/** The screen upright, in points and in pixels: a small simulator, at one pixel a point. */
const SCREEN = { width: 390, height: 844 };
/** The status bar above the page, and Safari's own bar below it. */
const TOP = 47;
const BOTTOM = 84;
/** Where the page's one control stands, in its CSS pixels, and its marks. */
const CONTROL = { x: 100, y: 150, width: 100, height: 44 };
const MARKS = [156, 172, 188];

const names = new Map<string, string>(Object.entries(scripts).flatMap(([name, text]) => (typeof text === 'string' ? [[text, name] as const] : [])));

/** The address asked for, also where it is given to Firefox inside one of its own. */
const addressIn = (url: string) => (url.startsWith('http') ? url : (new URL(url).searchParams.get('url') ?? url));

export interface StandIn {
	device: InstanceType<typeof internals.IosDevice>;
	core: InstanceType<typeof internals.Core>;
	/** Every call to Appium, simctl (`simctl`) and the Mac (`$`), in order. */
	log: string[];
	/** Writes a line of its own between the calls. */
	mark(text: string): void;
	close(): Promise<void>;
}

export function standIn(target: IosTarget): StandIn {
	const log: string[] = [];
	const folder = mkdtempSync(join(tmpdir(), 'ci-stand-in-'));
	const plain = (text: string) => text.replaceAll(JSON.stringify(folder).slice(1, -1), 'TMP').replaceAll(folder, 'TMP').replaceAll('\\\\', '/').replaceAll('\\', '/');
	const say = (line: string) => void log.push(plain(line));
	const said = (args: unknown[]) => args.map((arg) => JSON.stringify(arg) ?? 'undefined').join(', ');

	// ---- the page, and the browser around it ----
	// Firefox is given its first page before it is asked for it (device.ts `launch`).
	const page = { url: target.browser === 'firefox' ? BLANK : 'about:blank', document: 1, keys: false, typed: '', marked: false, field: false, dark: target.screen.dark, reduced: false, zone: 'UTC' };
	let landscape = false;
	const go = (url: string) => Object.assign(page, { url, document: page.document + 1, keys: false, typed: '', marked: false });
	const screen = () => (landscape ? { width: SCREEN.height, height: SCREEN.width } : SCREEN);
	const view = () => ({ width: screen().width, height: screen().height - TOP - BOTTOM });
	const viewport = () => ({
		innerWidth: view().width,
		innerHeight: view().height,
		devicePixelRatio: 1,
		visual: { offsetLeft: 0, offsetTop: 0, width: view().width, height: view().height, scale: 1 },
		scrollX: 0,
		scrollY: 0
	});
	const functions: Record<string, (...args: never[]) => unknown> = {
		seek: ({ css }: { css: string }) => ((page.field = css === 'input'), 'found'),
		target: () => ({ rect: CONTROL, viewport: viewport() }),
		paint: () => ((page.marked = true), MARKS),
		erase: () => void (page.marked = false),
		aimed: () => null,
		pressArm: () => 'armed',
		pressSeen: () => ({ doc: 'armed', down: 'button', up: 'button', click: 'button', held: 0, stillFor: 9999 }),
		url: () => page.url
	};
	const script = (source: string, args: unknown[]): unknown => {
		if (source === scripts.START) return { done: true, value: functions[String(args[1])]?.(...(args[2] as never[])) ?? null };
		if (source === scripts.DOC) return { url: page.url, token: `d${page.document}`, ready: 'complete' };
		if (source === scripts.VIEWPORT) return viewport();
		if (source === scripts.LANDSCAPE) return landscape;
		if (source === scripts.SEES) return { bodyText: bodySize(target.screen.text), dark: page.dark, reducedMotion: page.reduced, timeZone: page.zone };
		if (source === scripts.FOCUSED_VALUE) return page.typed;
		if (source === scripts.BLUR) return void (page.keys = false);
		if (source === scripts.TYPING_ROOM) return { typing: page.keys, ...view(), ratio: 1 };
		if (source === scripts.FIELD_COVER) return { typing: false, missing: 0 };
		if (source === scripts.MARKED_FOCUSED) return page.keys;
		if (source === 'mobile: deviceScreenInfo') return { scale: 1, statusBarSize: { height: TOP } };
		if (source === 'mobile: calibrateWebToRealCoordinatesTranslation') return { offsetX: 0, offsetY: TOP, pixelRatioX: 1, pixelRatioY: 1 };
		if (source === 'mobile: queryAppState') return 4;
		if (source === 'mobile: tap') return void (page.keys ||= page.field);
		return null;
	};

	const element = (type: string, { x, y, width, height }: { x: number; y: number; width: number; height: number }, label: string, inside = '') =>
		`<XCUIElementType${type} type="XCUIElementType${type}" label="${label}" visible="true" x="${x}" y="${y}" width="${width}" height="${height}">${inside}</XCUIElementType${type}>`;
	const tree = () => {
		const all = { x: 0, y: 0, ...screen() };
		const web = element('WebView', { x: 0, y: TOP, ...view() }, '');
		const bar = element('Button', { x: 20, y: all.height - BOTTOM, width: all.width - 40, height: 44 }, 'Address');
		return `<?xml version="1.0"?><AppiumAUT>${element('Application', all, 'Safari', element('Window', all, '', web + bar))}</AppiumAUT>`;
	};
	const found = (value: string): string[] => {
		if (value === 'XCUIElementTypeKeyboard') return page.keys ? ['keys'] : [];
		if (value === '**/XCUIElementTypeWebView') return ['web'];
		if (value === '**/XCUIElementTypeWindow') return ['window'];
		if (value === 'hasKeyboardFocus == true') return page.keys ? ['field'] : [];
		return [];
	};

	const methods: Record<string, (...args: never[]) => unknown> = {
		execute: (source: string, ...args: unknown[]) => script(source, args),
		getAppiumContexts: () => [{ id: 'NATIVE_APP' }, { id: 'WEBVIEW_1.1', url: page.url, title: '' }],
		switchAppiumContext: () => undefined,
		getPageSource: tree,
		findElements: (_using: string, value: string) => found(value).map((id) => ({ 'element-6066-11e4-a52e-4f735466cecf': id })),
		isElementDisplayed: () => true,
		getElementRect: (id: string) => (id === 'keys' ? { x: 0, y: screen().height - 290, width: screen().width, height: 290 } : { x: 0, y: 0, ...screen() }),
		getElementAttribute: (_id: string, name: string) => (name === 'hittable' ? 'true' : ''),
		elementClick: () => undefined,
		elementClear: () => void (page.typed = ''),
		elementSendKeys: (_id: string, text: string) => void (page.typed += text),
		isKeyboardShown: () => page.keys,
		hideKeyboard: () => void (page.keys = false),
		getOrientation: () => (landscape ? 'LANDSCAPE' : 'PORTRAIT'),
		setOrientation: (to: string) => void (landscape = to === 'LANDSCAPE'),
		navigateTo: go,
		back: () => go(page.url),
		forward: () => go(page.url),
		refresh: () => go(page.url),
		updateSettings: () => undefined,
		setTimeouts: () => undefined,
		deleteSession: () => undefined
	};
	/** A call as the log has it: a script by its name in scripts.ts, a page call by its function. */
	const line = (method: string, args: unknown[]) => {
		if (method !== 'execute') return `${method}(${said(args)})`;
		const [source, ...given] = args as [string, ...unknown[]];
		if (source === scripts.START) return `page ${String(given[1])}(${said(given[2] as unknown[])})`;
		return `${names.get(source) ?? source}(${said(given)})`;
	};
	const session = new Proxy({ sessionId: 'S' } as Record<string, unknown>, {
		get(own, key) {
			if (typeof key === 'symbol' || key in own) return own[key as string];
			const method = methods[key];
			return (
				method &&
				(async (...args: never[]) => {
					say(line(key, args));
					return (await method(...args)) as unknown;
				})
			);
		}
	}) as unknown as WebdriverIO.Browser;

	// ---- the simulator, and the Mac ----
	const picture = () => {
		const { width, height } = screen();
		const png = new PNG({ width, height });
		png.data.fill(255);
		if (page.marked)
			MARKERS.forEach((hex, i) => {
				const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
				for (let y = TOP + MARKS[i]! - 4; y < TOP + MARKS[i]! + 4; y++) for (let x = 145; x < 155; x++) png.data.set([...rgb, 255], (y * width + x) * 4);
			});
		return PNG.sync.write(png);
	};
	const database = join(folder, 'PerSitePreferences.db');
	const db = new DatabaseSync(database);
	db.exec("CREATE TABLE default_preferences (preference TEXT, default_value); INSERT INTO default_preferences VALUES ('PerSitePreferencesCamera', 1)");
	db.close();
	const defaults = new Map<string, string>();
	let booted = true;

	const simctl = Simctl.prototype as unknown as { exec: (command: string, options: { args?: string[] }) => Promise<{ stdout: string; stderr: string }> };
	const realExec = simctl.exec;
	simctl.exec = async (command, { args = [] }) => {
		say(`simctl ${command} ${args.join(' ')}`.trimEnd());
		if (command === 'get_app_container') return { stdout: `${folder}/app\n`, stderr: '' };
		if (command === 'shutdown' || command === 'boot') booted = command === 'boot';
		// Given as a program that runs: it says at once that the simulator has booted.
		if (command === 'bootstatus') {
			const monitor = Object.assign(new EventEmitter(), { isRunning: false, start: async () => void setImmediate(() => monitor.emit('exit', 0, null)) });
			return monitor as never;
		}
		if (command === 'list') return { stdout: JSON.stringify({ devices: { iOS: [{ udid: 'UDID', name: 'stand-in', state: booted ? 'Booted' : 'Shutdown', isAvailable: true }] } }), stderr: '' };
		if (command === 'openurl') go(addressIn(args.at(-1)!));
		if (command === 'ui' && args[1] === 'appearance') page.dark = args[2] === 'dark';
		if (command === 'spawn' && args[1] === 'defaults') {
			const [verb, , key, , value] = args.slice(2) as [string, string, string, string, string];
			if (verb === 'write') defaults.set(key, value === 'YES' ? '1' : value === 'NO' ? '0' : value);
			if (key === 'ReduceMotionEnabled') page.reduced = value === '1';
			return { stdout: `${defaults.get(key) ?? ''}\n`, stderr: '' };
		}
		return { stdout: '', stderr: '' };
	};
	const realFile = childProcess.execFile;
	childProcess.execFile = ((program: string, args: string[], _options: unknown, done: (error: Error | null, stdout: string, stderr: string) => void) => {
		say(`$ ${program} ${args.join(' ')}`.replace(/\.simulator-\d+/, '.simulator-#').replace(/--last \d+m/, '--last #m'));
		if (args.includes('screenshot')) writeFileSync(args.at(-1)!, picture());
		if (args.includes('-settimezone')) page.zone = args.at(-1)!;
		done(null, args.includes('PerSitePreferences.db') ? `${database}\n` : program === 'find' ? '' : args.includes('-gettimezone') ? `Time Zone: ${page.zone}\n` : (args.at(-1) ?? ''), '');
	}) as unknown as typeof childProcess.execFile;
	// A film: it records until it is interrupted.
	const realSpawn = childProcess.spawn;
	childProcess.spawn = ((program: string, args: string[]) => {
		say(`$ ${program} ${args.join(' ')}, until it is ended`);
		const child = Object.assign(new EventEmitter(), { exitCode: null as number | null, signalCode: null, stdout: new EventEmitter(), stderr: new EventEmitter(), kill });
		function kill(signal: string) {
			say(`the film is ended by ${signal}`);
			child.exitCode = 0;
			setImmediate(() => child.emit('exit', 0));
			return true;
		}
		setImmediate(() => child.stderr.emit('data', Buffer.from('Recording started')));
		return child;
	}) as unknown as typeof childProcess.spawn;
	// A Mac that has nothing else to do: a boot is waited for by its load (loadOff.ts).
	const realLoad = os.loadavg;
	os.loadavg = () => [0, 0, 0];
	syncBuiltinESMExports();
	const FOLDERS = ['SIMCTL_DEVICE_SET', 'MYBICOCCA_RESULTS'] as const;
	const before = FOLDERS.map((name) => process.env[name]);
	for (const name of FOLDERS) process.env[name] = folder;

	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: target.version, wda: '/wda' }, BLANK, folder);
	core.page = (context) => context.id.startsWith('WEBVIEW');
	core.browser = session;
	core.appium.stop = async () => say('Appium ended');
	core.session = async () => {
		say('a session');
		core.context = undefined;
		core.owner = undefined;
		core.mappings.clear();
	};
	const info: DeviceInfo = { platform: 'ios', browser: target.browser, browserVersion: target.version, system: `iOS ${target.version}`, device: target.device, screen: '', touch: true };
	const device = new internals.IosDevice(core, info, (c) => core.page(c) && !core.extra.has(c.id), new Token(), core.bundle);
	return {
		device,
		core,
		log,
		mark: (text) => say(`-- ${text}`),
		async close() {
			try {
				await device.close();
			} finally {
				simctl.exec = realExec;
				os.loadavg = realLoad;
				childProcess.execFile = realFile;
				childProcess.spawn = realSpawn;
				syncBuiltinESMExports();
				FOLDERS.forEach((name, i) => {
					if (before[i] === undefined) delete process.env[name];
					else process.env[name] = before[i];
				});
				rmSync(folder, { recursive: true, force: true });
			}
		}
	};
}
