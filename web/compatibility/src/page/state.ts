// The page's state as steps and scenarios ask for it, and the few things they change in the page that
// are not what is under test (a person's input always goes through the device).
import { describe, documents, frames, pause, popped, POPOVERS, reveal, topLayer, viewport, visibleOffset, within, type Control } from './dom.ts';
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
 * only the start of an answer (steps.ts, `until`): the last comings, and five files at most. A file the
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

/** How many layers are open, one above the other. */
export const depth = () =>
	document.querySelectorAll('dialog[open]').length +
	[...document.querySelectorAll(POPOVERS)].filter(popped).length;

/** What layer is open on top. */
export const layer = (): 'dialog' | 'popover' | null => topLayer()?.kind ?? null;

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

/** Opens the sheet a phone shows half open over the map and the month. False when there is none. */
export function openSheet(): boolean {
	const handle = document.querySelector<HTMLElement>('.sheet button.handle[aria-expanded="false"]');
	if (!handle?.getBoundingClientRect().width) return false;
	handle.click();
	return true;
}

export function closeSheet(): void {
	document.querySelector<HTMLElement>('.sheet button.handle')?.click();
}

/**
 * Whether the sheet over the map is raised to the top and has got there: on its way up its list's end is still
 * below the window. A scroll of the box round it counts against it: Chrome kept one that showed a row of the
 * lowered sheet, and the sheet seemed to stand at the top at once.
 */
export function sheetRaised(): boolean {
	const sheet = document.querySelector('.sheet button.handle[aria-expanded="true"]')?.closest('.sheet');
	const box = sheet?.parentElement;
	return !!box && sheet!.getBoundingClientRect().bottom + box.scrollTop <= box.getBoundingClientRect().bottom + 1;
}

/**
 * Draws the map's sheet down by its handle to its lowest place, as a finger does that rests before it lets go: a
 * flick lowers it by one place only. The click it ends in counts for nothing.
 */
export async function lowerSheet(): Promise<void> {
	const handle = document.querySelector<HTMLElement>('.sheet button.handle')!;
	const { left, top } = handle.getBoundingClientRect();
	const at = (type: string, clientY: number) =>
		handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: left + 1, clientY }));
	at('pointerdown', top);
	at('pointermove', top + 2 * innerHeight);
	await pause(60);
	at('pointermove', top + 2 * innerHeight);
	at('pointerup', top + 2 * innerHeight);
	handle.click();
}

/** What a field holds, a text editor's words included; null when there is no such field. */
export function written(css: string): string | null {
	let field: Control | null = null;
	for (const doc of documents()) if (!field) field = doc.querySelector<Control>(css);
	if (!field) return null;
	if (field.value !== undefined) return field.value;
	return field.isContentEditable ? field.innerText.replace(/\s+/g, ' ').trim() : null;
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

/** What the browser says of full screen for a page; null: nothing (an iPhone, which enlarges the video itself). */
export const fullScreen = (): boolean | null => (document as { fullscreenEnabled?: boolean }).fullscreenEnabled ?? null;

/** The path a link leads to. */
export const destination = (css: string) =>
	document.querySelector<HTMLAnchorElement>(css)?.pathname ?? null;

/**
 * Marks the control nearest the bottom of the top dialog or menu, the one a browser bar would cover,
 * and returns the selector to seek it by; null when there is none. A menu's is looked for too: one that
 * opened invisible is open for the page all the same (Safari 26.0, rented Mac, 25 Dec 2026).
 */
export function lowest(): string | null {
	document.querySelector('[data-ci-lowest]')?.removeAttribute('data-ci-lowest');
	const top = topLayer();
	if (!top) return null;
	const bottom = visibleOffset(visualViewport, { x: scrollX, y: scrollY }).top + (visualViewport?.height ?? innerHeight);
	const controls = [...top.element.querySelectorAll<Control>('button, a[href]')].filter((e) => {
		const r = e.getBoundingClientRect();
		return !e.disabled && r.width > 24 && r.height > 24 && r.top > 0 && r.bottom <= bottom;
	});
	controls.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
	if (!controls.length) return null;
	controls[0].setAttribute('data-ci-lowest', '');
	return '[data-ci-lowest]';
}

/**
 * Whether the element shows whole: no edge clipped by a box that scrolls, nor covered, nor, on a page the
 * browser zoomed, outside the part of it that shows. Looked at in the middle of each edge, since a rounded
 * button's corners are not its own.
 */
function whole(e: Element) {
	const r = e.getBoundingClientRect();
	if (r.width < 4 || r.height < 4) return false;
	const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
	const edges = [
		[x, r.top + 2],
		[x, r.bottom - 2],
		[r.left + 2, y],
		[r.right - 2, y]
	];
	const part = zoomedPart();
	return edges.every(([x, y]) => {
		if (part && (x < part.left || x > part.left + part.width || y < part.top || y > part.top + part.height)) return false;
		const hit = document.elementFromPoint(x, y);
		return !!hit && e.contains(hit);
	});
}

/**
 * What shows of a page zoomed away from the scale its viewport asked for, in the coordinates of client
 * rects; null at that scale, where the window shows all of it (within 0.02, as audit.ts looks). Firefox
 * zooms to a field it gives the keys to and stays so after the keys go while the field keeps its focus:
 * the check-in dialog's code field on a phone with large text, 221 of its 320 pixels shown at 72,131,
 * its close button cut by the top of the screen and Cancel in plain view (android-29-phone-firefox-3,
 * CI run 52734021486).
 */
function zoomedPart(): { left: number; top: number; width: number; height: number } | null {
	if (!window.visualViewport) return null;
	const content = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
	const asked = Number(/initial-scale=([\d.]+)/.exec(content)?.[1] ?? 1);
	const { visual } = viewport();
	if (Math.abs(visual.scale - asked) <= 0.02) return null;
	return { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height };
}

/**
 * Marks the button that closes the top dialog (close, cancel, in either language) and returns the
 * selector to seek it by; null when there is none. Of several, the one in sight, as a person picks:
 * in a low window a dialog's title and close button scroll with its form, and the dialog opens
 * scrolled to its first field, the close button half out of sight above it and Cancel in plain view
 * (Firefox on a phone on its side, CI's landscape configurations), or Firefox zoomed to that field. Not Cancel
 * where the dialog can go back: there it leads to the page before in the same sheet, which stays open (importing a
 * calendar, the window 209 px high, CI run 52878852159).
 */
export function closer(): string | null {
	document.querySelector('[data-ci-closer]')?.removeAttribute('data-ci-closer');
	const top = topLayer();
	if (top?.kind !== 'dialog') return null;
	const buttons = [...top.element.querySelectorAll('button')].filter((e) =>
		/^(chiudi|annulla|close|cancel)/i.test((e.getAttribute('aria-label') ?? e.textContent ?? '').trim())
	);
	const named = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim();
	const goesBack = [...top.element.querySelectorAll('button')].some((e) => /^(indietro|back)$/i.test(named(e)));
	const closing = goesBack ? buttons.filter((e) => /^(chiudi|close)/i.test(named(e))) : [];
	const from = closing.length ? closing : buttons;
	const button = from.find(whole) ?? from[0];
	if (!button) return null;
	button.setAttribute('data-ci-closer', '');
	return '[data-ci-closer]';
}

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

/** The last finger gesture as the page saw it (setup.ts `gestures`), or null. */
export const lastGesture = () => {
	const all = window.__ciGestures ?? [];
	return all.length ? all[all.length - 1] : null;
};

/** What the setup noted of this page load: the trace, and the last presses and focus changes. */
export const trace = () => ({
	trace: window.__ciTrace ?? [],
	inputs: window.__ciInputs ?? []
});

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

/**
 * The size the page's text is drawn at on the screen: the median height of the first line of each
 * text in `main` (a text node with letters, in an element at least 4 px each way, not hidden), in
 * the screen's pixels (devicePixelRatio and the visual viewport's scale). What is drawn, not what is
 * styled: Firefox on Android follows the system's text size by scaling the page (its devicePixelRatio
 * grows and CSS sizes stay; a layout that would be narrower than 320 CSS px is zoomed out to fit),
 * which no computed font size shows. Visually hidden headings (1 px boxes kept for screen readers) are left out, and no single
 * text decides. Null when `main` shows no text.
 */
export function textSize(): number | null {
	const heights = mainTexts()
		.map(({ lines }) => lines[0].height)
		.sort((x, y) => x - y);
	return heights.length ? heights[Math.floor(heights.length / 2)] * onScreen() : null;
}

/**
 * How wide each text of `main` that takes one line is drawn, in the screen's pixels, by its words (a
 * text shown twice, once). Widths grow as the letters do; a line's height is rounded twice, above and
 * under the baseline (26 px text to 32 px: 30 px high to 38, 1.27 times for 1.23).
 */
export function lineWidths(): Record<string, number> {
	const widths: Record<string, number> = {};
	for (const { words, lines } of mainTexts()) if (lines.length === 1) widths[words] ??= lines[0].width * onScreen();
	return widths;
}

/** How large the page sets 1rem, in CSS px. */
export const rootSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

const onScreen = () => devicePixelRatio * (visualViewport?.scale ?? 1);

/** The first text of each element in `main` that shows, with the lines it takes. */
function mainTexts() {
	const root = document.querySelector('main') ?? document.body;
	const texts: { words: string; lines: DOMRect[] }[] = [];
	const range = document.createRange();
	for (const e of root.querySelectorAll<HTMLElement>('*')) {
		const text = [...e.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && /\p{L}/u.test(n.textContent ?? ''));
		if (!text) continue;
		const r = e.getBoundingClientRect();
		if (r.width < 4 || r.height < 4) continue;
		const style = getComputedStyle(e);
		if (style.visibility !== 'visible' || style.display === 'none' || Number(style.opacity) === 0) continue;
		range.selectNodeContents(text);
		const lines = [...range.getClientRects()];
		if (lines.length && lines[0].height >= 4) texts.push({ words: (text.textContent ?? '').trim(), lines });
	}
	return texts;
}

/**
 * The texts set smaller than `least` px, each with its size. What a picture shows is no text to read
 * (the app in miniature, in the themes' preview), nor is what the map or a PDF draws.
 */
export function smallTexts(least: number): string[] {
	const found = new Set<string>();
	for (const e of document.body.querySelectorAll<HTMLElement>('*')) {
		if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) continue;
		if (e.closest('script, style, noscript, .preview[data-palette], .maplibregl-map, .textLayer')) continue;
		const r = e.getBoundingClientRect();
		const style = getComputedStyle(e);
		if (r.width <= 1 || r.height <= 1 || style.visibility !== 'visible') continue;
		const size = parseFloat(style.fontSize);
		if (size < least - 0.01) found.add(`${size.toFixed(1)}px ${describe(e)}`);
	}
	return [...found];
}

/**
 * How wide the first shown of `css` is, in CSS pixels and in the screen's, and how many times larger
 * than designed the text is, as the app measured it; with the size class of the chip it is in
 * (IconChip's sm, md or lg), if any. Null where none shows.
 */
export function iconSize(css: string): { width: number; drawn: number; text: number; chip: string | null } | null {
	for (const e of document.querySelectorAll(css)) {
		const { width } = e.getBoundingClientRect();
		if (width)
			return {
				width,
				drawn: width * devicePixelRatio * (visualViewport?.scale ?? 1),
				text: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--text-scale')) || 1,
				chip: ['sm', 'md', 'lg'].find((size) => e.closest('.chip')?.classList.contains(size)) ?? null
			};
	}
	return null;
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

/**
 * Where the part of the page on the screen begins for the open dialog. Where that doesn't follow Firefox's
 * zoom, it stands in the middle between `--vv-top` and `--vv-bottom`, which the app is told in whole pixels
 * and Firefox may put at any fraction of one (302 for 301.5 before the turns, 185 for 185.47 after: a tablet
 * with Android 10, CI run 51964810772): from there it stands where it stood, to the hundredth. Told a pixel
 * or more beside it, the dialog is misplaced, and that counts.
 * Only for a dialog in the middle of what shows, as the PIN dialog: a sheet stands at the lower edge.
 */
function partTop(dialog: Element | null, seen: VisualViewport): number {
	const root = document.documentElement.style;
	const [above, under] = ['--vv-top', '--vv-bottom'].map((name) => parseFloat(root.getPropertyValue(name)));
	const told = (above - under + innerHeight - seen.height) / 2;
	const follows = dialog?.hasAttribute('data-zoomed');
	return !follows && Math.abs(told - seen.offsetTop) < 1 ? told : seen.offsetTop;
}

/**
 * Where the open dialog's parts are, to the hundredth of a pixel, how it fits the window and where
 * everything is scrolled: equal before and after turning when the dialog came back as it was. Where
 * Firefox enlarged the page and shows only a part of it, the places are those within that part, and the
 * third entry says so: Firefox moves the part as it likes, the dialog follows it (`--visible-left`,
 * `--visible-top`), and on the screen it stands where it stood.
 */
export function dialogPlaces(): string {
	const dialog = document.querySelector('dialog[open]');
	const seen = window.visualViewport;
	const enlarged =
		'mozInnerScreenX' in window && !!seen && seen.width < document.documentElement.clientWidth - 1;
	const from = enlarged ? { x: seen.offsetLeft, y: partTop(dialog, seen) } : { x: 0, y: 0 };
	const style = dialog?.getAttribute('style') ?? null;
	const parts = [
		...document.querySelectorAll('dialog[open], dialog[open] :is(h2, label, input, button)')
	].map((e) => {
		const r = e.getBoundingClientRect();
		return [r.x - from.x, r.y - from.y, r.width, r.height].map((n) => n.toFixed(2));
	});
	const state = [
		enlarged && style ? style.replace(/--visible-(left|top): [^;]*;\s*/g, '') : style,
		dialog?.hasAttribute('data-compact') ?? false,
		dialog?.hasAttribute('data-head-scrolls') ?? false,
		dialog?.hasAttribute('data-tiny') ?? false,
		scrollX,
		scrollY,
		...[...(dialog?.querySelectorAll('*') ?? [])].map((e) => e.scrollTop)
	];
	return JSON.stringify([parts, state, enlarged]);
}

/** A box in CSS pixels, within the window, and the largest radius of its corners. */
export interface Rounded {
	left: number;
	top: number;
	right: number;
	bottom: number;
	radius: number;
}

/**
 * What stands over the page while a dialog is open (the dialog, the app's top bar and its tab bar),
 * and where every element of the page is that is drawn and at rest, to the hundredth of a pixel. Two
 * kinds are left out: what is not drawn (the app's loading bar, at opacity 0), and what an animation
 * without an end moves, itself or around it (the previews in the settings). One that ends counts.
 */
export function standing(): { over: Rounded[]; dialog: boolean; places: string } {
	const shown = (css: string) => [...document.querySelectorAll(css)].filter((e) => e.getBoundingClientRect().width > 0);
	const dialogs = shown('dialog[open]');
	const over = [...dialogs, ...shown('[data-shell-topbar], [data-shell-tabbar]')].map((e) => {
		const { left, top, right, bottom } = e.getBoundingClientRect();
		const style = getComputedStyle(e);
		const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius];
		const most = Math.min(right - left, bottom - top) / 2;
		return { left, top, right, bottom, radius: Math.min(most, Math.max(...corners.map((c) => parseFloat(c) || 0))) };
	});
	const endless = new Set<Element | null>();
	for (const { effect } of document.getAnimations?.() ?? []) {
		if (!(effect instanceof KeyframeEffect) || effect.pseudoElement) continue;
		if (effect.getComputedTiming().endTime === Infinity) endless.add(effect.target);
	}
	const restless = (e: Element | null): boolean => !!e && (endless.has(e) || restless(e.parentElement));
	const drawn = [...document.body.querySelectorAll('*')].filter(
		(e) => (e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true) && !restless(e)
	);
	const places = drawn.map((e) => {
		const r = e.getBoundingClientRect();
		return [r.x, r.y, r.width, r.height].map((n) => n.toFixed(2)).join();
	});
	return { over, dialog: dialogs.length > 0, places: places.join(' ') };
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

export function turnedState(): unknown {
	const root = document.documentElement;
	const size = (css: string) => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;visibility:hidden;width:1px;' + css; document.body.append(e); const b = e.getBoundingClientRect(); e.remove(); return [Math.round(b.top * 10) / 10, Math.round(b.bottom * 10) / 10, Math.round(b.height * 10) / 10]; };
	const box = (e: Element | null | undefined) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
	const vv = visualViewport!;
	const fab = [...document.querySelectorAll<HTMLElement>('.fab:not(.secondary)')].pop();
	const fs = fab && getComputedStyle(fab);
	const fb = fab?.getBoundingClientRect();
	const hit = fb && document.elementFromPoint((fb.left + fb.right) / 2, (fb.top + fb.bottom) / 2);
	return { inner: [innerWidth, innerHeight], client: root.clientHeight, scroll: [Math.round(scrollY), root.scrollHeight], vv: [vv.width, vv.height, vv.offsetTop, vv.pageTop, vv.scale].map((n) => Math.round(n * 100) / 100), dvh: size('height:100dvh')[2], svh: size('height:100svh')[2], lvh: size('height:100lvh')[2], fixed: size('position:fixed;top:0;bottom:0'), dpr: devicePixelRatio, rail: box(document.querySelector('nav.side')), avatar: box(document.querySelector('nav.side')?.lastElementChild), fab: box(fab), fabStyle: fs && [fab!.className.replace(/svelte-\S+/g, ''), fs.opacity, fs.visibility, fs.transform, fs.bottom], hit: hit && hit.tagName + '.' + String(hit.className).slice(0, 30), vars: ['--fixed-height', '--vv-height', '--vv-bottom', '--chrome-bottom'].map((n) => root.style.getPropertyValue(n)) };
}

export function watchRail(): void {
	const w = window as unknown as { __rail?: unknown[][]; __railStop?: boolean };
	const seen: unknown[][] = (w.__rail = []);
	const dvh = document.createElement('div');
	dvh.style.cssText = 'position:absolute;visibility:hidden;width:1px;top:0;height:100dvh';
	document.body.append(dvh);
	const at = performance.now();
	let last = '';
	const look = () => {
		if (w.__rail !== seen) return dvh.remove();
		const b = document.querySelector('nav.side')?.getBoundingClientRect();
		const now = [b && Math.round(b.top), b && Math.round(b.bottom), 'inner', innerHeight, 'vv', Math.round(visualViewport!.height), Math.round(visualViewport!.offsetTop), 'dvh', Math.round(dvh.getBoundingClientRect().height), 'fixed', document.documentElement.style.getPropertyValue('--fixed-height').slice(0, 6), 'y', Math.round(scrollY)];
		if (String(now) !== last) seen.push([Math.round(performance.now() - at), ...now]);
		last = String(now);
		requestAnimationFrame(look);
	};
	look();
}
export function railSeen(): unknown {
	const w = window as unknown as { __rail?: unknown[][] };
	const seen = w.__rail;
	w.__rail = undefined;
	return seen;
}
export async function scriptEnd(): Promise<unknown> {
	const from = scrollY;
	window.scrollTo(0, 99999);
	await new Promise((r) => setTimeout(r, 600));
	const end = [scrollY, visualViewport!.pageTop, document.documentElement.scrollHeight, innerHeight];
	window.scrollTo(0, from);
	await new Promise((r) => setTimeout(r, 600));
	return end;
}
