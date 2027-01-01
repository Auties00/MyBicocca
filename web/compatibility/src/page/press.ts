// What a native press brought to the page, for the device to wait on its click before anything else
// runs. The next step's search (seek's reveal) once scrolled the page 4 to 16 ms after the finger was
// up, before Firefox delivered the click, which then went to what had come under the finger: the
// option was not chosen, the link not followed (Android Firefox, CI run 51860677083). `pressArm` starts
// counting, in the page's document and every same-origin frame's; `pressSeen` says what came since.
import { describe, documents } from './dom.ts';
import { TARGET } from './contract.ts';
import { documentId } from './state.ts';

/** What reached the page since `pressArm`: where the finger went down and up, a cancel, the click. */
export interface PressSeen {
	/** This document's id: another one means the press left the page. */
	doc: string;
	down: string | null;
	/** Whether the finger came down on the control the press was aimed at (`reached`); null where none was marked or it is gone. */
	downOnControl: boolean | null;
	up: string | null;
	cancelled: boolean;
	click: string | null;
	/**
	 * What the click reached where that is neither the control the press was aimed at nor inside it: the page
	 * moved under the finger as it came down (Firefox 122 scrolled back to the top 6 ms before the touch, and the
	 * click went to the paragraph where "Accedi con UniMiB" had stood, android-32-phone-firefox-1, CI run
	 * 51915312630). Null where it reached the control, or where no control was marked or it is gone.
	 */
	away: string | null;
	/** How long the page had not scrolled when the press was armed (ms; since the page loaded, where it never did). */
	stillFor: number;
	/** When the page first scrolled after the press was armed (ms after it), or null: it moved under the finger. */
	movedAfter: number | null;
	/**
	 * Where the page stood at the arm by its scroll and by its visible part, where the two disagree: Firefox 122 kept
	 * `visualViewport.offsetTop` at -50 against a `scrollY` of 50 for as long as nobody touched the page, and the
	 * touch put them together, moving the page under the finger (CI run 51921184939). Null where they agree.
	 */
	twoPlaces: { scrollY: number; pageTop: number } | null;
	/** The page kept the click from coming itself: a touchstart or touchend whose default it prevented. */
	prevented: boolean;
	/**
	 * The longest the page's main thread was held since the last ask (ms, by a 50 ms timer's gaps): long,
	 * and the click may still be queued behind it.
	 */
	held: number;
	/**
	 * A mouseup reached the page before the finger's own lift (pointerup): Safari gives no click after that. Of the
	 * iOS presses kept in our runs' evidence, 2215 had the mouseup after the lift and all of them their click; the 3
	 * with it before had none (iPad 18.6 and 26.0, iPhone 27.2).
	 */
	mouseBeforeUp?: boolean;
	/**
	 * Anything of the page changed since that mouseup: its DOM in any of its documents, its address or a scroll. Not
	 * an element put in and taken out at once, as the app measures the iPhone's text size 0.4 s after every touch, nor
	 * a file the page starts to load ahead.
	 */
	changedSinceMouseUp?: boolean;
	/** The first such change in words, where there was one. */
	change?: string;
	/** How long the finger was down, by the page's clock (ms), and whether any of the mouse's events came with it. */
	heldFor?: number | null;
	mouse?: boolean;
}

declare global {
	interface Window {
		__ciPress?: Omit<PressSeen, 'doc' | 'held' | 'changedSinceMouseUp'>;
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

/**
 * Whether a click reached the control: on it or inside it, on a label for it, or on a box around it where the
 * click's point lies in the control's own box (a control drawn over its parent's stretch, as `seek` allows). A
 * box around it hit elsewhere, the page moved under the finger to a gap between other things, is not.
 */
function reached(target: Element | null, control: Element, event: MouseEvent): boolean {
	if (!target) return false;
	if (control.contains(target) || target.closest('label')?.control === control) return true;
	if (!target.contains(control)) return false;
	const r = control.getBoundingClientRect();
	return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
}

/** Listens once per document; what each hears goes to this window's count, while one is armed. */
function listen(doc: Document) {
	const view = doc.defaultView;
	if (!view || listening.has(doc)) return;
	listening.add(doc);
	const options = { capture: true, passive: true };
	// Any scroll, the page's or a box's (scroll events do not bubble, but are heard as they come down).
	view.addEventListener(
		'scroll',
		() => {
			lastMove = performance.now();
			// Only a scroll before the click came: one the click itself caused is not the page moving under the finger.
			if (window.__ciPress && window.__ciPress.click === null && window.__ciPress.movedAfter === null) window.__ciPress.movedAfter = Math.round(lastMove - armedAt);
		},
		options
	);
	view.addEventListener(
		'pointerdown',
		(event) => {
			if (!window.__ciPress) return;
			window.__ciPress.down = name(event.target);
			downAt ??= event.timeStamp;
			const control = marked();
			const target = event.target as Node | null;
			const element = target && target.nodeType === Node.ELEMENT_NODE ? (target as Element) : null;
			window.__ciPress.downOnControl = control && control.isConnected ? reached(element, control, event) : null;
		},
		options
	);
	view.addEventListener(
		'pointerup',
		(event) => {
			if (!window.__ciPress) return;
			window.__ciPress.up = name(event.target);
			if (downAt !== undefined) window.__ciPress.heldFor ??= Math.round(event.timeStamp - downAt);
		},
		options
	);
	view.addEventListener(
		'mousedown',
		() => {
			if (window.__ciPress) window.__ciPress.mouse = true;
		},
		options
	);
	view.addEventListener(
		'mouseup',
		() => {
			if (!window.__ciPress || window.__ciPress.up !== null || window.__ciPress.mouseBeforeUp) return;
			window.__ciPress.mouseBeforeUp = true;
			// What came before counts as before.
			changes += lasting(watching?.takeRecords() ?? []);
			mouseUp = { at: performance.now(), changes, href: location.href };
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
			// Only the first click after the arm is the finger's: the app may click on its own inside the press
			// (a button that opens a file input, a download link added and clicked, a label's field).
			if (!window.__ciPress || window.__ciPress.click !== null) return;
			window.__ciPress.click = name(event.target);
			// The control marked as the click comes, before the app hears it: whatever the order of arm and seek.
			const control = marked();
			const target = event.target as Node | null;
			const element = target && target.nodeType === Node.ELEMENT_NODE ? (target as Element) : null;
			window.__ciPress.away = control && control.isConnected && !reached(element, control, event as MouseEvent) ? name(event.target) : null;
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

/** The control `seek` marked, in any document: what a press's click must reach. */
function marked(): Element | null {
	for (const doc of documents()) {
		const found = doc.querySelector('[' + TARGET + ']');
		if (found) return found;
	}
	return null;
}

/** When the page last scrolled, and when the press was armed (performance.now()). */
let lastMove: number | undefined;
let armedAt = 0;
/** When the finger came down (performance.now()). */
let downAt: number | undefined;
/** Changes to the documents' DOM since the arm, counted; and where they stood at a mouseup before the lift. */
let changes = 0;
let mouseUp: { at: number; changes: number; href: string } | undefined;
/** The first change after that mouseup, in words. */
let firstChange: string | undefined;
let watching: MutationObserver | undefined;

/**
 * How many of the changes of one task are still to be seen after it. An element put in and taken out within it
 * leaves nothing: app.html's probe of the text size counted as a change after every touch on iOS, so that no lost
 * click was ever known for one (the close button of a sheet, ios-26.0-phone-1 in CI run 52878852159). Nor does a
 * link to a file loaded ahead: the app puts some into the head after a press on "Blocco app", whether a click comes or not.
 * So does an `import()` the press itself began: what it then changes counts, within the 5 s a click is waited for.
 */
function lasting(records: readonly MutationRecord[]): number {
	// By its first record: one taken out first was the page's own, wherever it went before it was gone.
	const cameNew = new Map<Node, boolean>();
	for (const record of records) {
		for (const node of record.removedNodes) if (!cameNew.has(node)) cameNew.set(node, false);
		for (const node of record.addedNodes) if (!cameNew.has(node)) cameNew.set(node, true);
	}
	const ahead = (node: Node) => node.nodeName === 'LINK' && node.parentNode?.nodeName === 'HEAD' && /^(modulepreload|preload|prefetch)$/.test((node as HTMLLinkElement).rel);
	const passing = (node: Node) => cameNew.get(node) === true && (!node.isConnected || ahead(node));
	const left = records.filter((record) => {
		const nodes = [...record.addedNodes, ...record.removedNodes];
		return !nodes.length || !nodes.every(passing);
	});
	if (mouseUp && left.length) firstChange ??= inWords(left[0]);
	return left.length;
}

/** A change of the page in words, for a press that fails: what of which element. */
function inWords({ type, target, attributeName, addedNodes, removedNodes }: MutationRecord): string {
	const names = (nodes: NodeList) => [...nodes].slice(0, 3).map((n) => n.nodeName.toLowerCase()).join(', ');
	const of = (target.nodeType === Node.ELEMENT_NODE ? target : target.parentNode) as Element | null;
	const what = type === 'attributes' ? `its ${attributeName}` : type === 'characterData' ? 'its text' : [addedNodes.length && `${names(addedNodes)} put in`, removedNodes.length && `${names(removedNodes)} taken out`].filter(Boolean).join(', ');
	return `${of ? describe(of) : 'the page'}: ${what}`;
}

/** Starts counting what the next press brings; this document's id, to tell it from the next one. */
export function pressArm(): string {
	armedAt = performance.now();
	const v = window.visualViewport;
	const twoPlaces = v && Math.abs(v.pageTop - scrollY) > 1 ? { scrollY: Math.round(scrollY), pageTop: Math.round(v.pageTop) } : null;
	window.__ciPress = { down: null, downOnControl: null, up: null, cancelled: false, click: null, away: null, stillFor: Math.round(armedAt - (lastMove ?? 0)), movedAfter: null, twoPlaces, prevented: false, mouseBeforeUp: false, heldFor: null, mouse: false };
	downAt = undefined;
	for (const doc of documents()) listen(doc);
	changes = 0;
	mouseUp = undefined;
	firstChange = undefined;
	watching?.disconnect();
	watching = new MutationObserver((records) => void (changes += lasting(records)));
	for (const doc of documents()) watching.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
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

/** How long ago the page last scrolled, in ms; null where no scroll was heard. */
export function sinceScroll(): number | null {
	for (const doc of documents()) listen(doc);
	return lastMove === undefined ? null : Math.round(performance.now() - lastMove);
}

/** What came since `pressArm`, or null in a document where none was armed (a new one). */
export function pressSeen(): PressSeen | null {
	const seen = window.__ciPress;
	if (!seen) return null;
	// What held the thread until now counts too: the ask itself may be the first task after it.
	const answer: PressSeen = { ...seen, doc: documentId(), held: Math.round(Math.max(held, performance.now() - ticked - TICK)) };
	if (seen.mouseBeforeUp) {
		changes += lasting(watching?.takeRecords() ?? []);
		answer.changedSinceMouseUp = !mouseUp || changes > mouseUp.changes || location.href !== mouseUp.href || (lastMove ?? 0) > mouseUp.at;
		if (answer.changedSinceMouseUp) answer.change = firstChange ?? (mouseUp && location.href !== mouseUp.href ? 'its address' : 'a scroll');
	}
	held = 0;
	return answer;
}
