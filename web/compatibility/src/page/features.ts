// What the browser offers the app and what became of it: the map, the service worker, video, the
// camera, fonts and images, and the app's error and empty states.
import { describe, message, pause, shown } from './dom.ts';
import { WORKER_VERSION } from './options.ts';

let webgl: { webgl2: boolean; renderer: string | null } | undefined;
/**
 * Whether the browser gives WebGL 2, asked once: every context counts against the browser's limit,
 * and a context too many takes the oldest away, which could be the map's.
 */
function probeWebGL() {
	if (webgl) return webgl;
	const gl = document.createElement('canvas').getContext('webgl2');
	webgl = { webgl2: !!gl, renderer: gl ? String(gl.getParameter(gl.RENDERER)) : null };
	gl?.getExtension('WEBGL_lose_context')?.loseContext();
	return webgl;
}

/**
 * The map: whether WebGL is there, whether the map drew (a canvas ready, not blank, with WebGL draw
 * calls made), and the fallback's text where it shows instead.
 */
export function map() {
	const canvas = document.querySelector('.maplibregl-canvas');
	const container = canvas?.closest('.canvas');
	const draws = window.__ciDraws ?? 0;
	const fallback = document.querySelector('.failed[role="status"]');
	return {
		...probeWebGL(),
		draws,
		canvas: !!canvas,
		classes: container?.className ?? null,
		drawn: draws > 0 && !!document.querySelector('.canvas.ready:not(.blank) .maplibregl-canvas'),
		fallback: fallback && shown(fallback) ? (fallback.textContent ?? '').trim() : null
	};
}

/** Whether a service worker controls the page. */
export const controlled = () => !!navigator.serviceWorker?.controller;

/** Whether the browser knows a CSS feature (`CSS.supports`), as the app's layout depends on it. */
export const supports = (condition: string) => CSS.supports(condition);

/**
 * The versions of the app kept whole for offline use. The service worker installs with what the app
 * starts from only, and once a page is idle fetches the rest, after which it marks the version so (the
 * app's lib/offline/offlineFiles.ts).
 */
export async function keptOffline() {
	const kept: string[] = [];
	for (const name of await caches.keys())
		if (name.startsWith('start-') && (await (await caches.open(name)).match('/_app/kept-offline')))
			kept.push(name.slice('start-'.length));
	return kept;
}

/** As on a first visit: no service worker, and nothing kept for offline use. */
export async function dropWorker() {
	for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
	for (const name of await caches.keys()) await caches.delete(name);
}

/** The version of the app this page is, from the script that starts it: a worker's page says its own. */
export const pageVersion = () =>
	Array.from(document.scripts, (script) => /\bversion: "([^"]+)"/.exec(script.textContent ?? '')?.[1]).find(Boolean) ?? '';

/**
 * The version of the app whose service worker is in charge of this page, as that worker itself says
 * (the site puts the answer before it); '' while none is, it is not activated or does not answer.
 */
export async function workerVersion(): Promise<string> {
	const worker = navigator.serviceWorker?.controller;
	if (worker?.state !== 'activated') return '';
	const { port1, port2 } = new MessageChannel();
	try {
		return await new Promise<string>((resolve) => {
			port1.onmessage = (event) => resolve(String(event.data));
			setTimeout(() => resolve(''), 2000);
			worker.postMessage(WORKER_VERSION, [port2]);
		});
	} finally {
		port1.close();
	}
}

/** The state of each worker of a registration; null where there is none. */
export type Workers = Record<'installing' | 'waiting' | 'active', ServiceWorkerState | null>;

/**
 * What became of the service worker, for an offline check that waited in vain. Where nothing is
 * registered it asks for the app's worker once, to say why it does not register.
 */
export async function workerState() {
	if (!('serviceWorker' in navigator)) return { error: 'no service worker in this browser' };
	const registrations = await navigator.serviceWorker.getRegistrations();
	const states = registrations.map(
		(r): Workers => ({ installing: r.installing?.state ?? null, waiting: r.waiting?.state ?? null, active: r.active?.state ?? null })
	);
	let error = '';
	if (!registrations.length)
		error = await navigator.serviceWorker.register('/service-worker.js').then(
			() => 'registers when asked',
			(e: unknown) => message(e)
		);
	// How far the install got: what each of its caches holds by now.
	const cached: Record<string, number> = {};
	try {
		for (const name of await caches.keys()) cached[name] = (await (await caches.open(name)).keys()).length;
	} catch (e) {
		error += (error ? '; ' : '') + 'caches: ' + message(e);
	}
	return { controlled: !!navigator.serviceWorker.controller, states, error, cached };
}

/**
 * Whether the browser asked for this page as a desktop does: its user agent names no phone or tablet system
 * (Chrome's and Firefox's desktop site send a Linux desktop's). The page's own word where the browser's menu
 * says nothing: Firefox 162 draws its desktop site switch with no state a screen reader could read
 * (37.0-foldable-firefox-1, CI run 51842647471).
 */
export const asksDesktop = () => !/Android|iPhone|iPad|Mobile/.test(navigator.userAgent);

/** Whether this browser can play the lessons (HLS, or H.264 and AAC through MSE). */
export const playsVideo = () =>
	!!document.createElement('video').canPlayType('application/vnd.apple.mpegurl') ||
	!!window.MediaSource?.isTypeSupported('video/mp4; codecs="avc1.4d401f,mp4a.40.2"');

/**
 * Whether there is a camera to scan with, as the app decides it (its lib/qr/camera.ts canScanQr): a
 * secure page with the media API and a camera among its devices, or devices it cannot list. The app
 * offers no scanner without one, and opens its code fields at once.
 */
export async function hasCamera() {
	if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return false;
	try {
		return (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'videoinput');
	} catch {
		return true;
	}
}

/** Waits for the fonts in use to load or fail, at most `timeout` ms. */
async function fontsSettled(timeout: number) {
	await Promise.race([document.fonts.ready, pause(timeout)]);
}

/** A face's family, weight and style as a key: quotes and spacing aside, `normal` for none. */
function faceKey(family: string, weight: string, style: string) {
	const words = (text: string) => text.replace(/["']/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
	const weightOf = (text: string) => (words(text) || 'normal').replace(/\bnormal\b/g, '400').replace(/\bbold\b/g, '700');
	return `${words(family)}|${weightOf(weight)}|${words(style) || 'normal'}`;
}

/** The @font-face rules of the page's style sheets (those it can read), nested rules included. */
function fontFaceRules(): CSSFontFaceRule[] {
	const found: CSSFontFaceRule[] = [];
	const walk = (rules: CSSRuleList | undefined) => {
		for (const rule of rules ? [...rules] : []) {
			if (rule instanceof CSSFontFaceRule) found.push(rule);
			else if (rule instanceof CSSImportRule) walk(readable(rule.styleSheet));
			else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
		}
	};
	const readable = (sheet: CSSStyleSheet | null) => {
		try {
			return sheet?.cssRules;
		} catch {
			// Another origin's sheet: its faces are not known, and its failures are counted.
			return undefined;
		}
	};
	for (const sheet of [...document.styleSheets]) walk(readable(sheet));
	return found;
}

/**
 * Faces whose every source is `local()`: a metric override of a font the system may not have (the
 * app's size-adjusted fallbacks of Arial and Georgia, absent on Linux). Such a face that finds no
 * font is skipped by the browser for the next family in the stack, as the CSS means: nothing was to
 * be downloaded, so it is no failure to paint. A face with a `url()` still counts when it fails.
 */
function localOnlyFaces(): Set<string> {
	const local = new Set<string>();
	const fetched = new Set<string>();
	for (const rule of fontFaceRules()) {
		const style = rule.style;
		const key = faceKey(
			style.getPropertyValue('font-family'),
			style.getPropertyValue('font-weight'),
			style.getPropertyValue('font-style')
		);
		const src = style.getPropertyValue('src');
		(/\burl\(/i.test(src) || !/\blocal\(/i.test(src) ? fetched : local).add(key);
	}
	for (const key of fetched) local.delete(key);
	return local;
}

/**
 * What failed to paint: fonts that did not load (a face only of `local()` fonts aside: see
 * `localOnlyFaces`), and images that finished loading without a picture. Waits up to `timeout` ms
 * for fonts still loading; lazy images not yet asked for are not counted.
 */
export async function paintFailures(timeout = 5000) {
	await fontsSettled(timeout);
	const local = localOnlyFaces();
	const fonts: string[] = [];
	document.fonts.forEach((face) => {
		if (face.status !== 'error' || local.has(faceKey(face.family, face.weight, face.style))) return;
		fonts.push(`${face.family} ${face.weight} ${face.style}`);
	});
	const images: string[] = [];
	await Promise.all(
		[...document.images].map(async (img) => {
			if (!img.complete || !(img.currentSrc || img.getAttribute('src'))) return;
			if (img.naturalWidth > 0) return;
			// A picture without a size of its own (some SVGs) has no natural width either: decoding
			// tells them from a broken one.
			try {
				await img.decode();
			} catch {
				images.push(describe(img) + ' ' + (img.currentSrc || img.src).slice(0, 120));
			}
		})
	);
	return { fonts, images };
}

/**
 * The error and empty states the page shows. Errors: every visible `role=alert` (an ErrorState's page
 * variant among them) and an ErrorState's notice over stale data, but those `except` matches. Empty: each
 * EmptyState's title.
 */
export function states(except?: string) {
	const text = (e: Element) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
	const errors = [...document.querySelectorAll('[role="alert"], .stale[role="status"]')]
		.filter((e) => shown(e) && text(e) && !(except && e.matches(except)))
		.map((e) => describe(e) + ': ' + text(e));
	// By its title: a date picker's days without a free time are `.empty` too.
	const empties = [...document.querySelectorAll('.empty > .title')].filter(shown).map(text);
	return { errors, empties };
}
