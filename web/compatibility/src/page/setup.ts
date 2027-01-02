// The setup bundle (site/bundle.ts): runs in every document before the app's own scripts, with the options
// the server put in `window.__ciSetup`; without them it changes nothing. It fixes the clock and the
// language (and seeds the app's stored preference where asked), loses or blocks storage, takes WebGL
// away, keeps window.open from opening anything, counts WebGL draws, keeps the page's trace and input
// log, sends the production build's direct requests to Moodle to the university stand-in and the
// pictures of other hosts to the site, and reports every uncaught exception, unhandled rejection,
// console.error and anything asked of another host to the server (options.ts: ERROR_PATH).
// Each part is guarded: one that fails is reported and the others still run.
import locales from 'ci:locales';
import {
	ERROR_PATH,
	NO_SOURCE,
	OUTSIDE_PATH,
	OUTSIDE_PICTURES,
	type ErrorReport,
	type SetupOptions
} from './options.ts';

const now = () => Math.round(performance.now());

/** A message and a stack from anything thrown or logged. */
function explain(value: unknown): { message: string; stack?: string } {
	if (value instanceof Error || (value && typeof value === 'object' && 'message' in value)) {
		const error = value as Error;
		return { message: `${error.name ?? 'Error'}: ${error.message}`, stack: error.stack };
	}
	if (typeof value === 'string') return { message: value };
	try {
		return { message: JSON.stringify(value) ?? String(value) };
	} catch {
		return { message: String(value) };
	}
}

/** Sends one report. A beacon outlives the page; where it is refused, fetch with keepalive. */
function report(kind: ErrorReport['kind'], message: string, stack?: string) {
	const body: ErrorReport = {
		kind,
		page: location.pathname + location.search,
		message: message.slice(0, 2000),
		at: now()
	};
	// Not `Date`, which a scenario may have set (`clock`).
	if (performance.timeOrigin) body.thrown = Math.round(performance.timeOrigin + performance.now());
	if (stack) body.stack = stack.slice(0, 4000);
	const generation = window.__ciSetup?.generation;
	if (typeof generation === 'number') body.generation = generation;
	const text = JSON.stringify(body);
	try {
		if (navigator.sendBeacon?.(ERROR_PATH, text)) return;
	} catch {
		// Refused (too large, or no beacons here): fetch below.
	}
	fetch(ERROR_PATH, { method: 'POST', body: text, keepalive: true }).catch(() => {});
}

/** Notes what a page load depended on as it goes wrong: the app shows "500" and no more. */
function note(what: string, detail: unknown) {
	const { message } = explain(detail);
	const trace = window.__ciTrace;
	if (!trace) return;
	trace.push(`${now()} ms ${what}: ${message}`);
	if (trace.length > 200) trace.shift();
}

function guarded(part: string, run: () => void) {
	try {
		run();
	} catch (error) {
		const { message, stack } = explain(error);
		note('setup ' + part, error);
		report('setup', part + ': ' + message, stack);
	}
}

/** Errors, rejections and console.error, reported; the page's trace noted. */
function reporting() {
	// A ResizeObserver that answers a frame late is reported as an error, and older browsers do so a
	// few times over one resize. Only a loop goes on.
	let late: number[] = [];
	addEventListener('error', (event) => {
		if (!event.message) return;
		if (event.message.startsWith('ResizeObserver loop')) {
			late = [...late, performance.now()].filter((at) => performance.now() - at < 1000);
			if (late.length < 20) return;
		}
		const error = event.error as Error | undefined;
		// Where it was thrown, when it has no stack: nowhere for a script whose errors the browser keeps
		// to itself ("Script error.": another origin's, or one the web inspector ran).
		const where = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : NO_SOURCE;
		report('exception', event.message, error?.stack || where);
	});
	// After the page's own listeners: one that recovers (a reload) takes the rejection from the report.
	addEventListener('unhandledrejection', (event) =>
		setTimeout(() => {
			if (event.defaultPrevented) return;
			const { message, stack } = explain(event.reason);
			report('rejection', 'Unhandled ' + message, stack);
		})
	);
	const log = console.error;
	console.error = function (...args: unknown[]) {
		try {
			const parts = args.map(explain);
			for (const one of args) if (one instanceof Error) note('caught', one);
			report(
				'console',
				parts.map((p) => p.message).join(' '),
				parts.find((p) => p.stack)?.stack
			);
		} catch {
			// Reporting must never break the page's own logging.
		}
		return log.apply(console, args);
	};
	// A recording that would not play: the player says only that something went wrong.
	addEventListener(
		'error',
		(event) => {
			// Never throws into the page's errors (see `inputs`): an event whose target is denied.
			try {
				const media = event.target;
				if (media instanceof HTMLMediaElement)
					note(
						'media',
						`${media.error?.code} ${media.error?.message} (${media.currentSrc.slice(0, 80)})`
					);
			} catch {
				// Not a recording of the page's.
			}
		},
		true
	);
	addEventListener('vite:preloadError', (event: Event & { payload?: unknown }) =>
		note('code', event.payload)
	);
}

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

/** Where setup remembers what it last seeded, key by key, to tell its own value from a student's. */
const SEEDED = '__ci:seeded-language';
/** The app's stored language preference. */
const PREFERENCE = ['mybicocca:language', 'PARAGLIDE_LOCALE'];

function seededKeys(): Record<string, string> {
	try {
		return JSON.parse(localStorage.getItem(SEEDED) ?? '{}') as Record<string, string>;
	} catch {
		return {};
	}
}

/**
 * Forgets the seed of a preference key the page itself writes or removes (the student picked a
 * language), so that no later seed overwrites it, even with the same value. Runs in every document
 * the server serves, seeding or not.
 */
function watchPreference() {
	const proto = Storage.prototype;
	const { setItem, removeItem } = proto;
	const forget = (storage: Storage, key: string) => {
		if (storage !== localStorage || !PREFERENCE.includes(key)) return;
		const seeded = seededKeys();
		if (!(key in seeded)) return;
		delete seeded[key];
		setItem.call(localStorage, SEEDED, JSON.stringify(seeded));
	};
	proto.setItem = function (this: Storage, key: string, value: string) {
		setItem.call(this, key, value);
		forget(this, String(key));
	};
	proto.removeItem = function (this: Storage, key: string) {
		removeItem.call(this, key);
		forget(this, String(key));
	};
	return setItem;
}

/** The app's locale for a language tag: itself, else its base (`en-GB` is `en`), else none. */
function appLocale(tag: string, available: readonly string[]): string | undefined {
	const lower = tag.toLowerCase();
	return (
		available.find((locale) => locale.toLowerCase() === lower) ??
		available.find((locale) => locale.toLowerCase() === lower.split('-')[0])
	);
}

/**
 * The app's stored language preference, written before it runs as a student who chose it would have
 * it. A value setup wrote earlier is replaced (a scenario that changes the language and reloads gets
 * the new one); a value the app wrote, the student's own choice, is never touched.
 */
function seed(tag: string, write: Storage['setItem']) {
	const locale = appLocale(tag, locales);
	if (!locale) {
		note('seedLanguage', `${tag} is none of the app's locales (${locales.join(', ')})`);
		return;
	}
	const seeded = seededKeys();
	for (const key of PREFERENCE) {
		const stored = localStorage.getItem(key);
		if (stored !== null && stored !== seeded[key]) continue;
		write.call(localStorage, key, locale);
		seeded[key] = locale;
	}
	write.call(localStorage, SEEDED, JSON.stringify(seeded));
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
 * The last finger gestures as the page saw them, from its start: when the finger came down, how often it
 * moved, when it was lifted or cancelled, and whether anything scrolled meanwhile. For a swipe Chrome lost
 * (devices/android/firstSwipe.ts).
 */
function gestures() {
	type G = NonNullable<typeof window.__ciGestures>[number];
	const log: G[] = (window.__ciGestures = []);
	let current: G | undefined;
	const open = () => current && current.cancel === undefined && current.up === undefined;
	const options = { capture: true, passive: true };
	addEventListener(
		'pointerdown',
		(event) => {
			if (event.pointerType === 'mouse' || !event.isPrimary) return;
			current = { down: now(), moves: 0, scrolled: false };
			log.push(current);
			if (log.length > 5) log.shift();
		},
		options
	);
	addEventListener('pointermove', () => open() && current!.moves++, options);
	addEventListener('pointercancel', () => open() && (current!.cancel = now()), options);
	addEventListener('pointerup', () => open() && (current!.up = now()), options);
	addEventListener('scroll', () => open() && (current!.scrolled = true), options);
}

/** Whether the browser loaded this document or gave it back as it was left, and when, for a page that stays blank. */
function comings() {
	const log: string[] = (window.__ciShown = []);
	const add = (what: string) => {
		log.push(`${now()} ms ${what}`);
		if (log.length > 20) log.shift();
	};
	addEventListener('pageshow', (event) => add(event.persisted ? 'given back as it was left' : 'loaded'));
	addEventListener('pagehide', () => add('left'));
}

/** The last presses and where the focus went, for a press that did nothing. */
function inputs() {
	const log: string[] = (window.__ciInputs = []);
	const types = [
		'pointerdown',
		'pointerup',
		'pointercancel',
		'mousedown',
		'mouseup',
		'click',
		'keydown',
		'change',
		'focusin',
		'focusout',
		'cancel',
		'close',
		'scroll',
		'resize',
		// The app's notice of either moves the page (a simulator said so of a busy Mac, CI run 52810014436).
		'offline',
		'online'
	];
	for (const type of types)
		addEventListener(
			type,
			(event: Event) => {
				// The suite's own listener never throws into the page's errors. Firefox 162 reported
				// `Permission denied to access property "target"` as the page's exception while a page
				// was left loading (CI run 50965071702); a denied `event.target` here would be one such
				// (the report kept no stack to say whose code it was).
				try {
					const e = event.target;
					const what =
						e instanceof Element
							? e.tagName +
								(e.getAttribute('name') ? `[${e.getAttribute('name')}=${e.getAttribute('value')}]` : '') +
								(e.closest('label') && e.tagName !== 'LABEL' ? ' in a label' : '') +
								' ' +
								(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)
							: '';
					const at =
						event instanceof MouseEvent ? ` at ${Math.round(event.clientX)},${Math.round(event.clientY)}` : '';
					// Named keys only (Tab, Escape, Enter): what is typed stays out of the log.
					const key = event instanceof KeyboardEvent && event.key.length > 1 ? ' ' + event.key : '';
					log.push(
						`${now()} ${type}${key} ${what}${at} (${innerHeight} high, scrolled ${Math.round(scrollY)})`
					);
					if (log.length > 60) log.shift();
				} catch {
					// An event the page may not read: left out of the log.
				}
			},
			{ capture: true, passive: true }
		);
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

/** Where the production build asks Moodle's web service straight from the browser (its CORS lets it). */
const MOODLE_DIRECT = 'https://elearning.unimib.it/webservice/';

/**
 * The production build's requests to Moodle's web service go to the university stand-in, at the
 * address the site answers the relayed ones on (`/relay/<host><path>`), as a hosts file would send
 * them: nothing leaves the machine. Everything else is left alone.
 */
function university() {
	const original = window.fetch.bind(window);
	window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		if (!url.startsWith(MOODLE_DIRECT)) return original(input, init);
		const local = '/relay/' + url.slice('https://'.length);
		if (!(input instanceof Request)) return original(local, init);
		// A Request's body is a stream, which `new Request(local, input)` would need `duplex` for (Chrome
		// throws without it, older browsers know no such option): its bytes are read and sent again.
		const body = input.method === 'GET' || input.method === 'HEAD' ? undefined : await input.clone().arrayBuffer();
		const copy = new Request(local, {
			method: input.method,
			headers: input.headers,
			body,
			credentials: input.credentials,
			cache: input.cache,
			redirect: input.redirect,
			referrer: input.referrer,
			integrity: input.integrity,
			signal: input.signal
		});
		return original(copy, init);
	};
}

/**
 * Pictures of other hosts (options.ts: OUTSIDE_PICTURES) come from the site, which draws its own. The
 * app sets every one of them on an element that exists; one written in markup is stopped by the policy.
 */
function pictures() {
	const own = (value: unknown) => {
		const address = String(value);
		return OUTSIDE_PICTURES.some((known) => known.test(address)) ? OUTSIDE_PATH + address.slice('https://'.length) : address;
	};
	const shown = [
		[HTMLImageElement, 'src'],
		[HTMLVideoElement, 'poster']
	] as const;
	for (const [{ prototype }, name] of shown) {
		const property = Object.getOwnPropertyDescriptor(prototype, name);
		Object.defineProperty(prototype, name, {
			...property,
			set(value: unknown) {
				property?.set?.call(this, own(value));
			}
		});
	}
	const { setAttribute } = Element.prototype;
	Element.prototype.setAttribute = function (name: string, value: string) {
		const picture = shown.some(([type, attribute]) => name === attribute && this instanceof type);
		setAttribute.call(this, name, picture ? own(value) : value);
	};
}

/**
 * Nothing goes to another host. What a page loads is stopped by the site's policy (site/outside.ts) and
 * reported from here; the policy says nothing of going to a page or opening one, so that is stopped here:
 * links and new windows everywhere, an address the page sets itself where the browser tells of it
 * (Chromium 102, Safari 26.2, Firefox 147).
 */
function outside() {
	document.addEventListener('securitypolicyviolation', (event) => report('outside', event.blockedURI, event.effectiveDirective));
	const leaves = (address: string) => {
		const { protocol, hostname } = new URL(address, document.baseURI);
		return /^https?:$/.test(protocol) && hostname !== location.hostname;
	};
	addEventListener('click', (event) => {
		const link = event.composedPath().find((part) => part instanceof HTMLAnchorElement);
		if (event.defaultPrevented || !link?.href || !leaves(link.href)) return;
		event.preventDefault();
		report('outside', link.href, 'a link');
	});
	const { open } = window;
	window.open = (address, ...rest) => {
		if (!address || !leaves(String(address))) return open.call(window, address, ...rest);
		report('outside', String(address), 'window.open');
		return null;
	};
	const { navigation } = window as { navigation?: EventTarget };
	navigation?.addEventListener('navigate', (event) => {
		const { destination, cancelable } = event as Event & { destination: { url: string } };
		if (!leaves(destination.url)) return;
		if (cancelable) event.preventDefault();
		report('outside', destination.url, 'an address');
	});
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
	if (!options.blockStorage)
		guarded('seedLanguage', () => {
			// Setup's own writes go through the original setItem, so they are not taken for the student's.
			const write = watchPreference();
			if (options.seedLanguage && options.language) seed(options.language, write);
		});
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
