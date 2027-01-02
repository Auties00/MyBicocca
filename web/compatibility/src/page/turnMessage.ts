// The app's message on a phone turned on its side (phoneTurned.ts in the app): a phone stays upright, and
// turned it asks to be turned back, the page kept as it is beneath (owner's decision, 25 Dec 2026).
import { describe, shown } from './dom.ts';

/** Whether an element stands in the browser's top layer: a modal dialog or an open popover. */
function inTopLayer(e: Element | null): boolean {
	if (!e) return false;
	for (const selector of [':modal', ':popover-open'])
		try {
			if (e.matches(selector)) return true;
		} catch {
			// A selector this browser does not know.
		}
	return false;
}

/** What can take the focus by Tab or a screen reader's step, when shown. */
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * The message as a person meets it: whether the page marks it (html[data-phone-turned]), the message
 * itself (`.message[data-turn-message]`), its role and words, whether its box fills the window, the
 * points of a 5 by 5 grid over the window that land on something other than the message, the page's
 * root or nothing (an open modal dialog makes the message inert too, and hit testing passes over what is
 * inert), and what beneath it a finger, Tab or a screen reader could still reach: controls shown outside
 * the message, and the focus if it stands outside. Also whether a video is full screen, iOS's own player
 * included.
 */
export function turnMessage() {
	const marked = document.documentElement.hasAttribute('data-phone-turned');
	const message = [...document.querySelectorAll('.message[data-turn-message]')].find(shown) ?? null;
	const box = message?.getBoundingClientRect();
	// The window without a desktop's scroll bar, which a fixed box leaves out.
	const width = document.documentElement.clientWidth;
	const height = document.documentElement.clientHeight;
	const fills = !!box && box.left <= 1 && box.top <= 1 && box.right >= width - 1 && box.bottom >= height - 1;
	const through: string[] = [];
	for (let i = 0; i < 5; i++)
		for (let j = 0; j < 5; j++) {
			const hit = document.elementFromPoint(((i + 0.5) * innerWidth) / 5, ((j + 0.5) * innerHeight) / 5);
			// A hidden dialog is still hit by its backdrop: only what is drawn shows through.
			if (hit && hit !== document.documentElement && hit !== document.body && !message?.contains(hit) && shown(hit)) through.push(describe(hit));
		}
	// An open dialog's backdrop, drawn over the message, is hit as the dialog itself, which may be hidden.
	for (const dialog of document.querySelectorAll('dialog[open]')) {
		const backdrop = getComputedStyle(dialog, '::backdrop');
		const painted = backdrop.backgroundColor !== 'rgba(0, 0, 0, 0)' && backdrop.backgroundColor !== 'transparent';
		// A message in the page's own layer lies under every backdrop; one in the top layer is judged by the
		// hit tests above.
		if (backdrop.display !== 'none' && backdrop.visibility === 'visible' && painted && !inTopLayer(message)) through.push(`the backdrop of ${describe(dialog)}`);
	}
	const reachable = [...document.querySelectorAll(FOCUSABLE)]
		.filter((e) => !message?.contains(e) && !e.closest('[data-turn-message]') && shown(e))
		.slice(0, 5)
		.map(describe);
	const active = document.activeElement;
	const focusOutside =
		message && active && active !== document.body && !message.contains(active) && !active.closest('[data-turn-message]') && shown(active)
			? describe(active)
			: null;
	const o = screen.orientation as ScreenOrientation | undefined;
	return {
		/** What the browser says of its screen and window, for a failure to name its own numbers. */
		screen: `screen ${screen.width}x${screen.height} ${o ? `${o.type} ${o.angle}°` : 'no screen.orientation'}, window.orientation ${'orientation' in window ? String((window as Window & { orientation?: number }).orientation) : 'none'}, window ${innerWidth}x${innerHeight}`,
		marked,
		message: !!message,
		role: message?.getAttribute('role') ?? null,
		words: (message?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 200),
		fills,
		box: box ? [Math.round(box.left), Math.round(box.top), Math.round(box.right), Math.round(box.bottom)] : null,
		window: [width, height],
		through: [...new Set(through)].slice(0, 5),
		reachable,
		focusOutside,
		fullscreen:
			!!document.fullscreenElement ||
			!!(document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement ||
			[...document.querySelectorAll('video')].some((v) => !!(v as HTMLVideoElement & { webkitDisplayingFullscreen?: boolean }).webkitDisplayingFullscreen)
	};
}

/** A field's value and whether it holds the focus: what a turn and back must keep. */
export function fieldKept(css: string) {
	const field = document.querySelector<HTMLInputElement>(css);
	return field ? { value: field.value, focused: document.activeElement === field } : null;
}

/** Where the page stood two frames after it was told of its last scroll by `scrollPlace`; null until then. */
let toldAt: number | null = null;

/** Scrolls the window to `to` px from the top, if given; says where it stands. */
export function scrollPlace(to?: number): number {
	if (typeof to === 'number') {
		toldAt = null;
		const before = scrollY;
		const told = (event?: Event) => {
			if (event && event.target !== document) return;
			document.removeEventListener('scroll', told, true);
			requestAnimationFrame(() => requestAnimationFrame(() => (toldAt = Math.round(scrollY))));
		};
		document.addEventListener('scroll', told, true);
		scrollTo({ top: to, behavior: 'instant' });
		// A page that did not move is told of nothing.
		if (scrollY === before) told();
	}
	return Math.round(scrollY);
}

/** Where the page stood once it had been told of the scroll `scrollPlace` made; null while it has not. */
export const scrollTold = (): number | null => toldAt;

/**
 * What a press at the middle of `css` would meet: `control` (it or what is inside it), `picture` (the player's
 * `.surface`, as once its controls have stepped aside: they turn `pointer-events: none` at once while still
 * fading), `missing`, or what else lies there.
 */
export function pressMeets(css: string): string {
	const control = document.querySelector(css);
	if (!control) return 'missing';
	const r = control.getBoundingClientRect();
	const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
	if (hit && (hit === control || control.contains(hit))) return 'control';
	if (hit?.matches('.surface')) return 'picture';
	return hit ? hit.tagName.toLowerCase() + (typeof hit.className === 'string' && hit.className ? '.' + hit.className.trim().split(/\s+/)[0] : '') : 'nothing';
}
