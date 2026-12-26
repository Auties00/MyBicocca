// What a native press brought to the page, for the device to wait on its click before anything else
// runs. The next step's search (seek's reveal) once scrolled the page 4 to 16 ms after the finger was
// up, before Firefox delivered the click, which then went to what had come under the finger: the
// option was not chosen, the link not followed (Android Firefox, CI run 51860677083). `pressArm` starts
// counting, in the page's document and every same-origin frame's; `pressSeen` says what came since.
import { describe, documents } from './dom.ts';
import { documentId } from './state.ts';

/** What reached the page since `pressArm`: where the finger went down and up, a cancel, the click. */
export interface PressSeen {
	/** This document's id: another one means the press left the page. */
	doc: string;
	down: string | null;
	up: string | null;
	cancelled: boolean;
	click: string | null;
	/** The page kept the click from coming itself: a touchstart or touchend whose default it prevented. */
	prevented: boolean;
	/**
	 * The longest the page's main thread was held since the last ask (ms, by a 50 ms timer's gaps): long,
	 * and the click may still be queued behind it.
	 */
	held: number;
}

declare global {
	interface Window {
		__ciPress?: Omit<PressSeen, 'doc' | 'held'>;
	}
}

/** The main thread's longest hold since the last ask, measured while a press is armed. */
let held = 0;
let ticked = 0;
let ticking: ReturnType<typeof setInterval> | undefined;
const TICK = 50;

const listening = new WeakSet<Document>();

// A frame's element is of its own window's Element, not this one's: told by its node type.
const name = (target: EventTarget | null) =>
	target && (target as Node).nodeType === Node.ELEMENT_NODE ? describe(target as Element) : 'the page';

/** Listens once per document; what each hears goes to this window's count, while one is armed. */
function listen(doc: Document) {
	const view = doc.defaultView;
	if (!view || listening.has(doc)) return;
	listening.add(doc);
	const options = { capture: true, passive: true };
	view.addEventListener(
		'pointerdown',
		(event) => {
			if (window.__ciPress) window.__ciPress.down = name(event.target);
		},
		options
	);
	view.addEventListener(
		'pointerup',
		(event) => {
			if (window.__ciPress) window.__ciPress.up = name(event.target);
		},
		options
	);
	view.addEventListener(
		'pointercancel',
		() => {
			if (window.__ciPress) window.__ciPress.cancelled = true;
		},
		options
	);
	view.addEventListener(
		'click',
		(event) => {
			if (window.__ciPress) window.__ciPress.click = name(event.target);
		},
		options
	);
	// Read as the events leave for the window, after the page's own listeners had their say: a touch
	// whose start or end the page prevented gives no click. A touchstart listener may make iOS Safari
	// draw :active where the app alone would not: no scenario may judge a pressed look on iOS.
	for (const type of ['touchstart', 'touchend'])
		view.addEventListener(
			type,
			(event) => {
				if (window.__ciPress && event.defaultPrevented) window.__ciPress.prevented = true;
			},
			{ passive: true }
		);
}

/**
 * The page's own document listened to as the bundle loads, before the app's scripts (site/inject.ts):
 * an app listener on the window that stops a click (a tap beside an open menu) runs after these, so
 * the click is still heard. A frame's document is listened to at the first `pressArm` that finds it.
 */
export function listenForPresses() {
	listen(document);
}

/** Starts counting what the next press brings; this document's id, to tell it from the next one. */
export function pressArm(): string {
	window.__ciPress = { down: null, up: null, cancelled: false, click: null, prevented: false };
	for (const doc of documents()) listen(doc);
	held = 0;
	ticked = performance.now();
	clearInterval(ticking);
	const timer = (ticking = setInterval(() => {
		const now = performance.now();
		held = Math.max(held, now - ticked - TICK);
		ticked = now;
	}, TICK));
	// Not for ever: a press is waited for 20 s at most.
	setTimeout(() => clearInterval(timer), 30_000);
	return documentId();
}

/** What came since `pressArm`, or null in a document where none was armed (a new one). */
export function pressSeen(): PressSeen | null {
	const seen = window.__ciPress;
	if (!seen) return null;
	// What held the thread until now counts too: the ask itself may be the first task after it.
	const answer = { ...seen, doc: documentId(), held: Math.round(Math.max(held, performance.now() - ticked - TICK)) };
	held = 0;
	return answer;
}
