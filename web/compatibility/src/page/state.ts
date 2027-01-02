// The page's state as steps and scenarios ask for it, and the few things they change in the page that
// are not what is under test (a person's input always goes through the device).
import { type Control, documents, frames, reveal, visibleOffset, within } from './dom.ts';
import { THEME_KEY } from './options.ts';

/**
 * What is still on its way, or true once the page has shown its content. The error page may give way
 * to the page again: the app reloads once when its code fails to load as it starts.
 */
export function pending(player = true): true | string {
	const heading = document.querySelector('main h1, h1');
	if (heading?.textContent?.trim() === '500')
		return 'the app shows its error page. ' + (window.__ciTrace ?? []).join('; ');
	if (!heading) return 'no heading yet: ' + soFar();
	if (document.querySelector('.sk')) return 'still loading';
	// The app's own words for a storage that takes long (its ErrorState.svelte): the page follows, or the error.
	if (document.querySelector('[data-still-reading]')) return 'the saved data is still being read';
	// A lesson player (Player.svelte) has settled once its bar or its failure notice is there: before
	// that, axe and the layout checks would pass the page without the bar. `player` false: the caller
	// waits for the player's controls itself, under its own limit.
	if (player && [...document.querySelectorAll('.stage > video')].some((video) => !video.parentElement!.querySelector('.scrub, .overlay.error')))
		return 'the lesson player shows neither its bar nor its failure notice yet';
	// By the app's own marks (MapCanvas.svelte, MapView.svelte), there before the map's code has loaded.
	// Where the map can't be drawn (no WebGL 2) it never is ready, and a note says so.
	const waits = document.querySelector('.canvas:not(.ready)') && !document.querySelector('.failed[role="status"]');
	return waits ? 'the map is not ready' : true;
}

/**
 * How far a page without a heading has come: how it came on the screen, which files of the app's start
 * are here, and whether the app started (app.html's mark). For a page left at once that was blank when
 * Back came to it, and said no more than that (Firefox 162, CI run 51976516744). Short, as a wait keeps
 * only the start of an answer (wait.ts, `until`): the last comings, and five files at most. A file the
 * server refused has ended too, so its status is named; a browser that tells none says "ended" of all.
 */
function soFar(): string {
	const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	const files = [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map((l) => l.href);
	const ended = new Map(
		(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((e) => e.responseEnd > 0).map((e) => [e.name, e.responseStatus])
	);
	const refused = (file: string) => (ended.get(file) ?? 0) >= 400;
	const missing = files.filter((file) => !ended.has(file) || refused(file));
	const named = missing.slice(0, 5).map((file) => file.split('/').pop() + (refused(file) ? ` (${ended.get(file)})` : ''));
	const here = files.some((file) => ended.get(file)) ? 'here' : 'ended';
	return [
		(window.__ciShown ?? []).slice(-4).join(', ') || 'not shown yet',
		`navigation ${navigation?.type ?? 'unknown'}`,
		document.readyState,
		`${files.length - missing.length} of ${files.length} start files ${here}` + (named.length ? `, not ${named.join(' ')}` : ''),
		(window as { __mybicoccaStarted?: boolean }).__mybicoccaStarted ? 'started' : 'not started'
	].join('; ');
}

/**
 * Signs the demo out of all it remembers, so no scenario meets another's bookings; the theme stays.
 * Storage that is blocked has nothing to forget.
 */
export async function forget(): Promise<void> {
	try {
		const theme = localStorage.getItem(THEME_KEY);
		sessionStorage.clear();
		localStorage.clear();
		if (theme) localStorage.setItem(THEME_KEY, theme);
	} catch {
		// Blocked storage throws: there is nothing in it.
	}
	// Each delete's answer, and when, in the page's trace: a forget that never answers names the database
	// it waited on (desktop Firefox 162, "forget did not answer in 30000 ms", 25 Dec 2026).
	const noted = (line: string) => {
		const trace = window.__ciTrace;
		if (!trace) return;
		trace.push(`${Math.round(performance.now())} ms forget: ${line}`);
		if (trace.length > 200) trace.shift();
	};
	for (const name of ['mybicocca-demo', 'mybicocca'])
		await new Promise<void>((done) => {
			try {
				const asked = performance.now();
				const request = indexedDB.deleteDatabase(name);
				noted(`deleting ${name}`);
				// A page left while it opened this database can hold it, frozen in the back/forward cache:
				// a message on the app's channel makes Chrome drop that page (idb.ts, `whileOpening`).
				const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(`mybicocca:open:${name}`);
				const timer = setInterval(() => channel?.postMessage('waiting'), 500);
				request.onsuccess = request.onerror = request.onblocked = (event: Event) => {
					noted(`${name} ${event.type} after ${Math.round(performance.now() - asked)} ms`);
					clearInterval(timer);
					channel?.close();
					done();
				};
			} catch (error) {
				noted(`${name} threw: ${String(error)}`);
				done();
			}
		});
}

/** What a field holds, a text editor's words included; null when there is no such field. */
export function written(css: string): string | null {
	let field: Control | null = null;
	for (const doc of documents()) if (!field) field = doc.querySelector<Control>(css);
	if (!field) return null;
	if (field.value !== undefined) return field.value;
	return field.isContentEditable ? field.innerText.replace(/\s+/g, ' ').trim() : null;
}

/** Whether the field stands with a password's in one form, or in one dialog. */
export function inSignIn(css: string): boolean {
	return documents().some((doc) => !!doc.querySelector(css)?.closest('form, dialog')?.querySelector('input[type="password"]'));
}

/**
 * Gives a file field a small text file, as the system's chooser does once a file is picked there: no driver
 * reaches that chooser on every browser, so whether it opens is not checked. False without such a field.
 */
export function attach(css: string, name: string, type: string, text: string): boolean {
	const field = document.querySelector<HTMLInputElement>(css);
	if (field?.type !== 'file' || field.disabled) return false;
	const picked = new DataTransfer();
	picked.items.add(new File([text], name, { type }));
	field.files = picked.files;
	for (const event of ['input', 'change']) field.dispatchEvent(new Event(event, { bubbles: true }));
	return true;
}

/** Whether the focus is in the element, or the element is in it. */
export const focused = (css: string) =>
	!!document.activeElement?.closest(css) ||
	!!document.querySelector(css)?.contains(document.activeElement);

export const exists = (css: string) => !!document.querySelector(css);

/** What an element says to a person: its name, else its text; null where there is none. */
export const saying = (css: string): string | null => {
	const e = document.querySelector(css);
	return e && (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim();
};

/** What the browser says of full screen for a page; null: nothing (an iPhone, which enlarges the video itself). */
export const fullScreen = (): boolean | null => (document as { fullscreenEnabled?: boolean }).fullscreenEnabled ?? null;

/** The path a link leads to. */
export const destination = (css: string) =>
	document.querySelector<HTMLAnchorElement>(css)?.pathname ?? null;

/** Scrolls the element to the middle of the window. False when there is none. */
export function center(css: string): boolean {
	const e = document.querySelector(css);
	if (!e) return false;
	reveal(e, 'center', 'nearest');
	return true;
}

/** Puts the focus on an element, nothing scrolling: where a walk by keyboard starts. False when it did not take it. */
export function focusOn(css: string): boolean {
	const e = document.querySelector<HTMLElement>(css);
	e?.focus({ preventScroll: true });
	return !!e && document.activeElement === e;
}

/** Takes the focus away, as a tap on nothing does: the keyboard goes. */
export function blur(): void {
	(document.activeElement as HTMLElement | null)?.blur?.();
}

/**
 * Clicks an element from the page's side. Only for what a scenario sets up and does not test (a link
 * followed while the network is cut): a student's presses go through the device.
 */
export function click(css: string): boolean {
	const e = document.querySelector<HTMLElement>(css);
	if (!e) return false;
	e.click();
	return true;
}

/** Goes to an address after this call has answered, so the answer is not lost with the document. */
export function go(href: string, replace = false): void {
	setTimeout(() => (replace ? location.replace(href) : location.assign(href)), 0);
}

/** Loads the page again as the browser's own button does, after this call has answered, as `go`. */
export function loadAgain(): void {
	setTimeout(() => location.reload(), 0);
}

/** The last finger gesture as the page saw it (inputLog.ts `gestures`), or null. */
export const lastGesture = () => {
	const all = window.__ciGestures ?? [];
	return all.length ? all[all.length - 1] : null;
};

/** What the setup noted of this page load: the trace, and the last presses and focus changes. */
export const trace = () => ({
	trace: window.__ciTrace ?? [],
	inputs: (window.__ciInputs ?? []).map((input) => input.told)
});

/** Whether the app raised a keyboard in this page by a field of its own, by the log above; null where that says nothing. */
export const keyboardRaised = () => (window.__ciInputs?.length ? window.__ciInputs.some((input) => input.raises) : null);

export const url = () => location.href;

/**
 * This document's id, made on the first ask and kept on its window (the desktop's ORIGIN reads the
 * same one): another document's differs, one given back by the back-forward cache keeps its own.
 */
export const documentId = () =>
	window.__ciDoc || (window.__ciDoc = Math.random().toString(36).slice(2) + Date.now().toString(36));

/** The most of the page's HTML `source` returns, in characters. */
const SOURCE_LIMIT = 2 * 1024 * 1024;

/** The page's HTML as it is now, for a failure's evidence; cut at 2 MB with a note saying so. */
export function source(): string {
	const html = document.documentElement.outerHTML;
	if (html.length <= SOURCE_LIMIT) return html;
	return (
		html.slice(0, SOURCE_LIMIT) +
		`\n<!-- cut by the suite: ${html.length - SOURCE_LIMIT} more characters of ${html.length} -->`
	);
}

/** Resolves after two frames: the page has laid out and drawn what came before. */
export async function frame(): Promise<true> {
	await frames(2);
	return true;
}

/** The language, theme and motion the page shows, for the check that a setting reached it. */
export function appearance() {
	const html = document.documentElement;
	return {
		lang: html.lang,
		theme: html.dataset.theme ?? null,
		dark: matchMedia('(prefers-color-scheme: dark)').matches,
		reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
		forcedColors: matchMedia('(forced-colors: active)').matches,
		standalone: matchMedia('(display-mode: standalone)').matches,
		// Safari's own word for a page opened from the Home Screen, with a manifest or without one.
		homeScreen: (navigator as Navigator & { standalone?: boolean }).standalone === true,
		// Behind another tab: what a person would not see (a tab a flow opened still in front).
		hidden: document.visibilityState === 'hidden'
	};
}

/** Whether a media query matches. */
export const media = (query: string) => matchMedia(query).matches;

/** Writes a value in localStorage (the theme a scenario starts with). False when storage is blocked. */
export function store(key: string, value: string): boolean {
	try {
		localStorage.setItem(key, value);
		return true;
	} catch {
		return false;
	}
}

/**
 * Makes the visual viewport report what an on-screen keyboard leaves (heights measured on real
 * phones), and tells the page with a resize; null gives it back its own values.
 */
export function fakeKeyboard(shape: { height: number; offsetTop: number } | null): boolean {
	const vv = window.visualViewport;
	if (!vv) return false;
	for (const key of ['height', 'offsetTop'] as const) {
		if (shape) Object.defineProperty(vv, key, { configurable: true, value: shape[key] });
		else delete (vv as unknown as Record<string, unknown>)[key];
	}
	vv.dispatchEvent(new Event('resize'));
	return true;
}

/** Whether a canvas (a PDF's page) has been given a size to draw in. */
export const canvasDrawn = (css: string) =>
	(document.querySelector<HTMLCanvasElement>(css)?.width ?? 0) > 0;

/** Whether a finger or a mouse would reach the middle of the element as things stand. */
export function reachable(css: string): boolean {
	const target = document.querySelector(css);
	if (!target) return false;
	const r = target.getBoundingClientRect();
	const y = r.top + r.height / 2;
	// A keyboard laid over the page hides what the page itself still counts as in view.
	const seen = window.visualViewport;
	const top = visibleOffset(seen, { x: scrollX, y: scrollY }).top;
	if (seen && (y < top || y > top + seen.height)) return false;
	return within(target);
}
