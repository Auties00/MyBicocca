// The setup bundle (site/bundle.ts): runs in every document before the app's own scripts, with the options
// the server put in `window.__ciSetup`; without them it changes nothing. It fixes the clock and the
// language, loses or blocks storage, takes WebGL
// away, keeps window.open from opening anything, counts WebGL draws, keeps the page's trace and input
// log, sends the production build's direct requests to Moodle to the university stand-in and the
// pictures of other hosts to the site, and reports every uncaught exception, unhandled rejection,
// console.error and anything asked of another host to the server (options.ts: ERROR_PATH).
// Each part is guarded: one that fails is reported and the others still run.
import type { SetupOptions } from './options.ts';
import { guarded, note, reporting } from './errorLog.ts';
import { outside, pictures, university } from './elsewhere.ts';
import { comings, gestures, inputs } from './inputLog.ts';

/**
 * The clock fixed at `at` as the document starts, running on from there. `Date` keeps its own
 * prototype, so dates made elsewhere (IndexedDB, other code) are still `instanceof Date`, subclasses
 * still work, and `Date()` called without `new` gives the time as text, as it does.
 */
function clock(at: number) {
	const RealDate = Date;
	const offset = at - RealDate.now();
	const current = () => RealDate.now() + offset;
	function FixedDate(...args: unknown[]) {
		if (!new.target) return new RealDate(current()).toString();
		return Reflect.construct(RealDate, args.length ? args : [current()], new.target);
	}
	Object.defineProperty(FixedDate, 'prototype', { value: RealDate.prototype });
	for (const [key, value] of [
		['now', current],
		['parse', RealDate.parse],
		['UTC', RealDate.UTC]
	] as const)
		Object.defineProperty(FixedDate, key, { value, writable: true, configurable: true });
	Object.defineProperty(FixedDate, 'length', { value: 7 });
	Object.defineProperty(FixedDate, 'name', { value: 'Date' });
	Object.defineProperty(RealDate.prototype, 'constructor', {
		value: FixedDate,
		writable: true,
		configurable: true
	});
	// Printed as the browser's own (`function Date() { [native code] }`), as code that sniffs it expects.
	const native = Function.prototype.toString.call(RealDate);
	Object.defineProperty(FixedDate, 'toString', { value: () => native, writable: true, configurable: true });
	window.Date = FixedDate as unknown as DateConstructor;
	// Formatting without a date formats now: the browser's real now, unless told. `format` is a bound
	// function each instance keeps: the same one each time it is read.
	const proto = Intl.DateTimeFormat.prototype;
	const format = Object.getOwnPropertyDescriptor(proto, 'format');
	if (format?.get) {
		const get = format.get;
		const kept = new WeakMap<Intl.DateTimeFormat, (date?: Date | number) => string>();
		Object.defineProperty(proto, 'format', {
			...format,
			get(this: Intl.DateTimeFormat) {
				let fixed = kept.get(this);
				if (!fixed) {
					const bound = get.call(this) as (date?: Date | number) => string;
					fixed = (date?: Date | number) => bound(date === undefined ? current() : date);
					kept.set(this, fixed);
				}
				return fixed;
			}
		});
	}
	const parts = proto.formatToParts;
	proto.formatToParts = function (this: Intl.DateTimeFormat, date?: Date | number) {
		return parts.call(this, date === undefined ? current() : date);
	};
}

/** The language the page sees, over the one the browser was launched with. */
function language(tag: string) {
	const base = tag.split('-')[0];
	const languages = Object.freeze(base !== tag ? [tag, base] : [tag]);
	Object.defineProperty(Navigator.prototype, 'language', { get: () => tag, configurable: true });
	Object.defineProperty(Navigator.prototype, 'languages', {
		get: () => languages,
		configurable: true
	});
}

const refused = (what: string) =>
	new DOMException(`The operation is insecure (${what} is blocked)`, 'SecurityError');

/** Storage throws, as in a browser that blocks it for the site. */
function block() {
	for (const name of ['localStorage', 'sessionStorage'] as const) {
		const get = () => {
			throw refused(name);
		};
		Object.defineProperty(window, name, { get, configurable: true });
	}
	if (window.IDBFactory) {
		const proto = IDBFactory.prototype as unknown as Record<string, unknown>;
		for (const name of ['open', 'deleteDatabase'])
			proto[name] = () => {
				throw refused('IndexedDB');
			};
		if ('databases' in proto) proto.databases = () => Promise.reject(refused('IndexedDB'));
	}
	if (window.CacheStorage) {
		const proto = CacheStorage.prototype as unknown as Record<string, unknown>;
		for (const name of ['open', 'has', 'delete', 'keys', 'match'])
			proto[name] = () => Promise.reject(refused('Cache storage'));
	}
	if (window.ServiceWorkerContainer)
		ServiceWorkerContainer.prototype.register = () => Promise.reject(refused('Service workers'));
	Object.defineProperty(Document.prototype, 'cookie', {
		get: () => '',
		set: () => {},
		configurable: true
	});
}

/**
 * IndexedDB noted as it goes wrong. With `loseAt`, the page's storage is taken away just before its
 * `loseAt`-th transaction (counted over the whole document, from 1), as when another tab or the browser
 * closes it between two reads: the connection is closed, so that transaction and every later one on it
 * throw, and the app must open it again.
 */
function indexedDb(loseAt: number | undefined) {
	if (!window.IDBFactory) return;
	const { open } = IDBFactory.prototype;
	IDBFactory.prototype.open = function (this: IDBFactory, name: string, version?: number) {
		const request = open.call(this, name, version);
		request.addEventListener('error', () => note('storage did not open', request.error));
		request.addEventListener('blocked', () => note('storage', 'blocked'));
		request.addEventListener('success', () => {
			request.result.addEventListener('versionchange', () => note('storage', 'asked to close'));
			request.result.addEventListener('close', () => note('storage', 'closed by the browser'));
		});
		return request;
	};
	const { transaction } = IDBDatabase.prototype;
	let uses = 0;
	IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
		if (++uses === loseAt) {
			note('storage', 'lost on purpose before transaction ' + uses);
			this.close();
		}
		try {
			const started = transaction.apply(this, args);
			started.addEventListener('abort', () => note('storage gave up', started.error));
			return started;
		} catch (error) {
			note('storage refused', error);
			throw error;
		}
	};
}

/** WebGL counted as it draws, and taken away where asked. */
function webgl(none: boolean) {
	// The iOS simulator draws WebGL through a stand-in for Metal that aborts Safari's GPU process on the
	// runners' virtual Macs. There the map shows what it shows any browser without WebGL.
	if (none)
		for (const kind of [window.HTMLCanvasElement, window.OffscreenCanvas]) {
			const proto = kind?.prototype as { getContext(kind: string, ...rest: unknown[]): unknown } | undefined;
			if (!proto) continue;
			const getContext = proto.getContext;
			proto.getContext = function (this: unknown, kind: string, ...rest: unknown[]) {
				return /webgl/i.test(kind) ? null : getContext.call(this, kind, ...rest);
			};
		}
	// What WebGL draws, so a map that did not crash is also known to have drawn.
	window.__ciDraws = 0;
	const calls = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'];
	for (const kind of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
		const proto = kind?.prototype as unknown as Record<string, unknown> | undefined;
		if (!proto) continue;
		for (const call of calls) {
			const original = proto[call];
			if (typeof original !== 'function') continue;
			proto[call] = function (this: unknown, ...args: unknown[]) {
				window.__ciDraws = (window.__ciDraws ?? 0) + 1;
				return original.apply(this, args);
			};
		}
	}
}

/**
 * Some browsers let a recording start by itself and some don't. Where it plays, its controls fade
 * after three seconds, before a slow device has found them: here it waits for a press everywhere.
 */
function noAutoplay() {
	const { play } = HTMLMediaElement.prototype;
	let pressed = false;
	for (const type of ['pointerdown', 'keydown'])
		addEventListener(type, () => (pressed = true), { capture: true, passive: true });
	HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
		if (pressed) return play.call(this);
		return Promise.reject(new DOMException('Not allowed before a press', 'NotAllowedError'));
	};
}

/**
 * A draft asks before it lets its page go, and nobody is there to answer: no page asks, and every
 * beforeunload listener still runs, as for a student (SvelteKit's `beforeNavigate`, E-Learning's
 * sign-in, which holds its socket's end from then on). Only what would ask is dropped: a listener's
 * preventDefault and returnValue, and what an `onbeforeunload` handler returns (the window's, the
 * body's or a frameset's, set as a property or as an attribute).
 */
function noLeavePrompt() {
	const event = BeforeUnloadEvent.prototype;
	Object.defineProperty(event, 'preventDefault', { configurable: true, writable: true, value() {} });
	Object.defineProperty(event, 'returnValue', { configurable: true, get: () => '', set() {} });
	// The window's own handler, wherever this browser keeps it. The body's and a frameset's set the
	// window's, and so does an `onbeforeunload` attribute on them, which no setter sees.
	let owner: object | null = window;
	while (owner && !Object.getOwnPropertyDescriptor(owner, 'onbeforeunload'))
		owner = Object.getPrototypeOf(owner) as object | null;
	const own = owner && Object.getOwnPropertyDescriptor(owner, 'onbeforeunload');
	const realGet = own?.get;
	const realSet = own?.set;
	if (!realGet || !realSet) throw Error('window.onbeforeunload is no accessor');
	const unanswered = new WeakSet<object>();
	let handler: unknown = null;
	const put = (value: unknown) => {
		handler = value;
		if (typeof value !== 'function') return void realSet.call(window, value);
		const run = value as (this: Window, event: Event) => unknown;
		const quiet = function (this: Window, event: Event) {
			run.call(this, event);
		};
		unanswered.add(quiet);
		realSet.call(window, quiet);
	};
	const handlerProperty = { configurable: true, get: () => handler, set: put };
	Object.defineProperty(window, 'onbeforeunload', handlerProperty);
	for (const element of [HTMLBodyElement, typeof HTMLFrameSetElement === 'undefined' ? undefined : HTMLFrameSetElement])
		if (element) Object.defineProperty(element.prototype, 'onbeforeunload', handlerProperty);
	// An attribute's handler, taken over as the event starts: first of all listeners, and a handler
	// keeps its place when its value changes.
	addEventListener(
		'beforeunload',
		() => {
			const current: unknown = realGet.call(window);
			if (typeof current === 'function' && !unanswered.has(current)) put(current);
		},
		true
	);
}

/** Every transaction ends as it would, and the page hears nothing of it. */
function silence() {
	const { transaction } = IDBDatabase.prototype;
	IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
		const made = transaction.apply(this, args);
		// Heard here first, on its way down to its requests too.
		for (const event of ['success', 'error', 'complete', 'abort'])
			made.addEventListener(event, (e) => e.stopImmediatePropagation(), true);
		return made;
	};
}

/**
 * Follows a link away from the page, itself: no driver is quick enough for the first moments of one. Or
 * only lays the link over the page's middle, from its first moment on, for a press: a browser's Back
 * passes over an entry nobody touched.
 */
function leave({ after, to }: NonNullable<SetupOptions['leave']>) {
	if (location.pathname.startsWith('/__ci/')) return;
	const link = document.createElement('a');
	link.href = to;
	if (after !== undefined) {
		setTimeout(() => {
			document.documentElement.append(link);
			link.click();
		}, after);
		return;
	}
	link.dataset.ciLeave = '';
	// SvelteKit's router leaves such a link to the browser. Any other it would follow in the same document,
	// which leaves nothing and lays no link anew.
	link.rel = 'external';
	link.textContent = 'Leave';
	link.style.cssText = 'position:fixed;top:30%;left:10%;width:80%;height:40%;z-index:2147483647;background:#fff';
	// Gone with its press: a page the browser kept is the app's own again when Back comes to it.
	link.addEventListener('click', () => setTimeout(() => link.remove()));
	document.documentElement.append(link);
}

function setup(options: Partial<SetupOptions>) {
	window.__ciTrace = [];
	guarded('reporting', reporting);
	if (options.now) {
		const at = options.now;
		guarded('clock', () => clock(at));
	}
	if (options.language) {
		const tag = options.language;
		guarded('language', () => language(tag));
	}
	if (options.build === 'prod') guarded('university', university);
	guarded('pictures', pictures);
	guarded('outside', outside);
	guarded('storage', () => indexedDb(options.blockStorage ? undefined : options.loseStorage));
	if (options.silentStorage) guarded('silentStorage', silence);
	const { leave: left } = options;
	if (left) guarded('leave', () => leave(left));
	if (options.blockStorage) guarded('blockStorage', block);
	guarded('webgl', () => webgl(!!options.noWebGL));
	if (options.noWindows)
		guarded('noWindows', () => {
			// What a web view with no second window gives the page: nothing to hold on to.
			window.open = () => null;
		});
	guarded('comings', comings);
	guarded('inputs', inputs);
	guarded('gestures', gestures);
	guarded('media', noAutoplay);
	guarded('beforeunload', noLeavePrompt);
}

// Once per document, even if the server's injection ran twice; and nothing at all in a document the
// server gave no options (options.ts).
if (window.__ciSetup && !window.__ciTrace) setup(window.__ciSetup);
