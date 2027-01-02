// Helpers shared by the page's checks. Nothing here runs on import.
import type { Viewport } from './contract.ts';
import type { AuditFinding } from './findings.ts';

/** Any element that can be pressed, with what a field has where it is one. */
export type Control = HTMLElement &
	Partial<Pick<HTMLInputElement, 'labels' | 'disabled' | 'value' | 'name' | 'type'>>;

/** The controls a person can press or type into. */
export const CONTROLS =
	'a[href],button,input,select,textarea,summary,[contenteditable="true"],[role="button"]';

/** Layers that open over a page as popovers. Tooltips and the toaster are not layers. */
export const POPOVERS = '[popover]:not([role="tooltip"],.toaster)';

export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Resolves after `count` animation frames: what was changed has been laid out and drawn. A page that
 * draws no frames (hidden, or a browser whose GPU stalled) gets `limit` ms instead of hanging the call:
 * false then, true once the frames have run.
 */
export const frames = (count = 2, limit = 1000) =>
	new Promise<boolean>((done) => {
		const timer = setTimeout(() => done(false), limit);
		const step = (left: number) => {
			if (left) requestAnimationFrame(() => step(left - 1));
			else {
				clearTimeout(timer);
				done(true);
			}
		};
		step(count);
	});

/**
 * Whether the page drew within `limit` ms: its next two animation frames have run, and with them what the page
 * itself put off to its next one (the focus given back once a dialog has closed: the app's lib/ui/modal.svelte.ts).
 * Told by the frames, not by the clock: Firefox may end a timer before `performance.now()` has come that far.
 */
export const drawn = (limit = 10_000): Promise<boolean> => frames(2, limit);

/**
 * Resolves once no animation or transition that ends is running (a page fading in after a resize, a
 * button easing to its colour): true then, or after `limit` ms what still runs, named, for the caller
 * to report. What is measured after it is what a person sees at rest. Two frames go by first, so that a
 * transition the last change starts a frame later is running when it is looked for. Endless ones (a
 * spinner) never come to rest and are not waited for; a browser without `getAnimations` has nothing to
 * wait for.
 */
export async function still(limit = 3000): Promise<true | string> {
	const end = Date.now() + limit;
	await frames(2);
	for (;;) {
		let running: Animation[];
		try {
			running = document.getAnimations().filter((a) => a.playState === 'running' && ends(a));
		} catch {
			return true;
		}
		if (!running.length) return true;
		const left = end - Date.now();
		if (left <= 0) return `still moving after ${limit} ms: ${running.slice(0, 5).map(animationName).join(', ')}${running.length > 5 ? ` and ${running.length - 5} more` : ''}`;
		await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => undefined))), pause(left)]);
		// What a finished animation leaves (its fill, the next transition it starts) is laid out first.
		await frames(1);
	}
}

/** An animation as a note names it: what animates (a CSS animation's name, a transition's property) and on what. */
function animationName(a: Animation) {
	const css = a as Animation & { animationName?: string; transitionProperty?: string };
	const what = css.animationName ? `animation ${css.animationName}` : css.transitionProperty ? `transition of ${css.transitionProperty}` : 'an animation';
	const target = (a.effect as KeyframeEffect | null)?.target;
	return target ? `${what} on ${describe(target)}` : what;
}

/** Whether an animation has an end: not repeated forever, not on a scroll timeline. */
function ends(a: Animation) {
	const end = a.effect?.getComputedTiming().endTime;
	return typeof end === 'number' && Number.isFinite(end) && (!a.timeline || a.timeline === document.timeline);
}

/** Waits until `test` answers truthy, or throws after `timeout` ms naming `what`. */
export async function until<T>(test: () => T, what: string, timeout = 30000): Promise<NonNullable<T>> {
	for (const end = Date.now() + timeout; ; await pause(50)) {
		const answer = test();
		if (answer) return answer as NonNullable<T>;
		if (Date.now() > end) throw Error('Timed out waiting for ' + what);
	}
}

/**
 * The page's document, then those of the same-origin frames in it, as a person sees them: one page (a
 * sign-in page mirrored into a frame of the sign-in tab).
 */
export function documents(): Document[] {
	const all: Document[] = [document];
	for (let i = 0; i < all.length; i++)
		for (const frame of all[i].querySelectorAll('iframe')) {
			let inner: Document | null = null;
			try {
				inner = frame.contentDocument;
			} catch {
				// Another origin's frame: nobody's to read.
			}
			if (inner) all.push(inner);
		}
	return all;
}

/** Where an element's frame puts its viewport in the page's: nothing for the page's own elements. */
export function frameOffset(e: Element): { x: number; y: number } {
	let x = 0,
		y = 0;
	for (let frame = e.ownerDocument.defaultView?.frameElement; frame; frame = frame.ownerDocument.defaultView?.frameElement) {
		const box = frame.getBoundingClientRect();
		const style = styleOf(frame);
		x += box.left + frame.clientLeft + parseFloat(style.paddingLeft);
		y += box.top + frame.clientTop + parseFloat(style.paddingTop);
	}
	return { x, y };
}

/** The computed style in the element's own window: an element of a frame has its frame's. */
export const styleOf = (e: Element, pseudo?: string) =>
	(e.ownerDocument.defaultView ?? window).getComputedStyle(e, pseudo);

/** Whether a popover is open: `:popover-open` from Chrome 114, `:open` in 112 and 113, else the polyfill's class. */
export function popped(e: Element) {
	for (const selector of [':popover-open', ':open'])
		try {
			return e.matches(selector);
		} catch {
			// Not a selector this browser knows: try the next.
		}
	return e.matches('.\\:popover-open');
}

/** The layer open on top: a dialog opened from a menu stands above it, even where the menu stays open. */
export function topLayer(): { kind: 'dialog' | 'popover'; element: Element } | null {
	const dialog = [...document.querySelectorAll('dialog[open]')].pop();
	const popover = [...document.querySelectorAll(POPOVERS)].find(
		(e) => popped(e) && (!dialog || dialog.contains(e))
	);
	if (popover) return { kind: 'popover', element: popover };
	return dialog ? { kind: 'dialog', element: dialog } : null;
}

/** How a failure names an element: tag, classes without Svelte's hashes, and what it says. */
export function describe(e: Element) {
	const field = e as Control;
	const label =
		e.getAttribute('aria-label') ||
		field.labels?.[0]?.textContent ||
		e.textContent ||
		field.name ||
		'';
	const classes = (e.getAttribute('class') || '').replace(/\S*svelte-\S+/g, '').trim();
	return (
		e.tagName.toLowerCase() +
		(classes ? '.' + classes.split(/\s+/).join('.') : '') +
		' "' +
		label.trim().replace(/\s+/g, ' ').slice(0, 50) +
		'"'
	);
}

/** Whether an element is drawn and can be met: not hidden, inert, faded through or collapsed. */
export function shown(e: Element) {
	if (e.closest('[inert],[aria-hidden="true"],[hidden]')) return false;
	// The content of a closed section keeps its boxes while it is not rendered.
	const closed = e.closest('details:not([open])');
	if (closed && !e.closest('summary')) return false;
	const style = styleOf(e);
	const r = e.getBoundingClientRect();
	return (
		style.visibility === 'visible' &&
		style.display !== 'none' &&
		// Faded out and let through on purpose.
		style.pointerEvents !== 'none' &&
		r.width > 1 &&
		r.height > 1
	);
}

/** Whether what a point hits is the element, inside it, or holds it. */
export const hits = (hit: Element | null, e: Element) => !!hit && (e.contains(hit) || hit.contains(e));

/**
 * As `hits`, and a label standing for the element counts too (a card whose link is stretched over it,
 * a label pressed for its field): the audit's rule.
 */
export const belongs = (hit: Element | null, e: Element) =>
	hits(hit, e) || hit?.closest('label')?.control === e;

/** Whether a finger at the middle of the element would reach it as things stand. */
export function within(e: Element) {
	const r = e.getBoundingClientRect();
	return hits(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), e);
}

/**
 * Whether a field is drawn by something else: too small to press, faded out or clipped away, as the
 * radios and checkboxes the design draws itself under a picture.
 */
export function drawnElsewhere(e: Element) {
	const r = e.getBoundingClientRect();
	const style = styleOf(e);
	return r.width < 4 || r.height < 4 || style.opacity === '0' || style.clipPath !== 'none';
}

/** What a person presses for a control: its label, for a field the design draws itself. */
export function pressedFor(e: Control): HTMLElement {
	return drawnElsewhere(e) && e.labels?.[0] ? e.labels[0] : e;
}

/**
 * Whether the document is wider than its window, and the deepest element sticking out, for a message
 * that points at the cause.
 */
export function overflow(doc: Document = document) {
	const root = doc.documentElement;
	if (root.scrollWidth <= root.clientWidth + 1) return null;
	const wide = [...doc.querySelectorAll('body *')]
		.filter((e) => e.getBoundingClientRect().right > root.clientWidth + 1)
		.pop();
	return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, wide };
}

/**
 * Scrolls an element into view at once. `instant` is newer than some of the browsers run: where the
 * browser refuses it, the scroll is asked for without a behaviour. The box round the map and its lowered
 * sheet stays where it is for what it shows already: it hides what is under the window and no finger scrolls
 * it, but the browser did, to put a button of the map or the sheet's handle in the middle, and the app raises
 * the sheet then.
 */
export function reveal(e: Element, block: ScrollLogicalPosition, inline: ScrollLogicalPosition) {
	const box = document.querySelector('.sheet')?.parentElement;
	const [at, around] = [e, box ?? e].map((of) => of.getBoundingClientRect());
	const shows = box && box.contains(e) && styleOf(box).overflowY === 'hidden' && at.top >= around.top - 1 && at.bottom <= around.bottom + 1;
	const top = box?.scrollTop;
	try {
		e.scrollIntoView({ block, inline, behavior: 'instant' });
	} catch {
		e.scrollIntoView({ block, inline });
	}
	if (shows) box.scrollTop = top!;
}

/** Whether this is a browser of an iPhone or iPad: only theirs know the property. */
const onIos = () => CSS.supports('-webkit-touch-callout', 'none');

/**
 * Scrolls the window at once, as `reveal` does an element. Browsers stop at the page's ends by
 * themselves. iOS does not (26.0: asked for 2346 where 1607 is the end, the page said 2346), and iOS 27
 * may keep such a place: scrolled 735 px in a page 735 px high, its fixed tab bar "above the window"
 * while the screen showed it in its place (iOS 27.0 and 27.2, CI runs 52122564327 and 51976516744;
 * WebKit bug 336173). There the end is reckoned here: by `innerHeight`, as `clientHeight` stays at what
 * shows with Safari's bars out (639 where 739 show, iOS 26.0).
 */
export function scrollWindow(options: { left?: number; top?: number }) {
	const to = { ...options };
	if (to.top !== undefined && onIos()) {
		const shows = Math.min(innerHeight, window.visualViewport?.height ?? innerHeight);
		to.top = Math.max(0, Math.min(to.top, document.documentElement.scrollHeight - shows));
	}
	try {
		scrollTo({ ...to, behavior: 'instant' });
	} catch {
		scrollTo(to);
	}
}

/**
 * Where the part of the window that shows starts, in the coordinates of client rects: the visual
 * viewport's page position less the window's scroll, which the standard makes equal to its
 * offsetTop and offsetLeft. Safari on iOS gives client rects and scrollY from the visible part itself
 * while its offsetTop still says how far that part is moved: pageTop - scrollY 0 where offsetTop said
 * 135 and 205 (iOS 26.0, a phone turned, the keys up) and 202 and 190 (iOS 15.5 upright), a fixed box
 * at top 0 reading minus that offset (rented Mac, 24 Dec 2026). Taking offsetTop off again put the
 * visible part where it was not: a field in view outside it, a button under the keys inside it. The
 * values a fake keyboard sets (state.ts `fakeKeyboard`) are taken as they are.
 */
export function visibleOffset(
	vv: Pick<VisualViewport, 'offsetLeft' | 'offsetTop' | 'pageLeft' | 'pageTop'> | null | undefined,
	scroll: { x: number; y: number }
): { left: number; top: number } {
	if (!vv) return { left: 0, top: 0 };
	if (Object.prototype.hasOwnProperty.call(vv, 'offsetTop')) return { left: vv.offsetLeft, top: vv.offsetTop };
	return { left: vv.pageLeft - scroll.x, top: vv.pageTop - scroll.y };
}

/** The viewport as the contract describes it. */
export function viewport(): Viewport {
	const vv = window.visualViewport;
	const offset = visibleOffset(vv, { x: scrollX, y: scrollY });
	return {
		innerWidth,
		innerHeight,
		devicePixelRatio,
		visual: {
			offsetLeft: offset.left,
			offsetTop: offset.top,
			width: vv?.width ?? innerWidth,
			height: vv?.height ?? innerHeight,
			scale: vv?.scale ?? 1
		},
		scrollX,
		scrollY
	};
}

/**
 * How high the window is and how much of it shows, from how far down, as the browser says it, and where the
 * top of `css` stands: one look, with nothing scrolled.
 */
export function windowShown(css?: string): { width: number; inner: number; shown: number; from?: number; top: number | null } {
	const part = css === undefined ? null : document.querySelector(css);
	return {
		width: innerWidth,
		inner: innerHeight,
		shown: window.visualViewport?.height ?? innerHeight,
		from: window.visualViewport?.offsetTop ?? 0,
		top: part ? part.getBoundingClientRect().top : null
	};
}

/** Safari 15, the only browser here without `overflow: clip`, gives some whole words a box too many. */
const extraBoxes = () => !CSS.supports('overflow', 'clip');

/**
 * Whether the end of a word lies on another line than its first letter: "Programmazio/ne" has one box
 * holding most of it too. Both letters count by all their boxes, for the one too many is never the only
 * place.
 */
function leavesLetters(text: Text, at: number, length: number, range: Range): boolean {
	const boxes = (i: number) => {
		range.setStart(text, at + i);
		range.setEnd(text, at + i + 1);
		return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 2);
	};
	const first = boxes(0);
	const last = boxes(length - 1);
	return first.length > 0 && last.length > 0 && last.every((b) => first.every((a) => b.top >= a.bottom - 1));
}

/**
 * Whether a word of the element's own text is split over lines. A box narrower than one of its words
 * splits it, a letter a line at worst. Long tokens (addresses, file names) may break; ordinary words
 * may not. The browser says which lines each word lies on. Works in frames too.
 */
export function splits(e: Element, range: Range) {
	const style: CSSStyleDeclaration & { webkitHyphens?: string } = styleOf(e);
	if (/nowrap|pre/.test(style.whiteSpace) || [style.hyphens, style.webkitHyphens].includes('auto'))
		return false;
	// Long names (packages, addresses) may break anywhere on purpose.
	if (style.overflowWrap === 'anywhere' || style.wordBreak === 'break-all') return false;
	if (style.clipPath !== 'none' || style.visibility !== 'visible') return false;
	// Hidden for the eye by a box a pixel wide that cuts off what it holds; or clamped, where the
	// ellipsis cuts the last word shown and the rest of it lies on a line that is not.
	for (let p: Element | null = e; p; p = p.parentElement) {
		const look = styleOf(p);
		if (look.overflow !== 'visible' && p.clientWidth < 4) return false;
		if ((look.webkitLineClamp && look.webkitLineClamp !== 'none') || look.textOverflow === 'ellipsis')
			return false;
	}
	for (const node of e.childNodes) {
		if (node.nodeType !== Node.TEXT_NODE) continue;
		for (const word of (node as Text).data.matchAll(/[^\s\u00a0/\u2010-\u2015-]+/g)) {
			if (word[0].length < 2 || word[0].length > 16) continue;
			// A blank to fill in, drawn as a line of underscores, may go on in the next line.
			if (!/[\p{L}\p{N}]/u.test(word[0])) continue;
			const at = word.index ?? 0;
			range.setStart(node, at);
			range.setEnd(node, at + word[0].length);
			// One word may come in more than one box on its line: it is split when a box lies wholly
			// below another.
			const boxes = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 2);
			const split = boxes.some((a) => boxes.some((b) => b.top >= a.bottom - 1));
			// Safari 15 adds a box on the next line to some whole words: one box holding most of the
			// word means it lies on one line there, unless its last letters have no place but below.
			const widest = Math.max(0, ...boxes.map((r) => r.width));
			const whole = boxes.reduce((sum, r) => sum + r.width, 0);
			if (split && (!extraBoxes() || widest < whole * 0.8 || leavesLetters(node as Text, at, word[0].length, range)))
				return true;
		}
	}
	return false;
}

/** Whether the element has text of its own, not only in its children. */
export const ownText = (e: Element) =>
	[...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n as Text).data.trim() !== '');

/** A message from anything thrown. */
export const message = (error: unknown) =>
	error instanceof Error ? error.name + ': ' + error.message : String(error);

const unread = new Map<string, { at: string; more: number }>();

/**
 * What `read` finds, one after the other. Where it throws, what it had found stays, and `couldNotRead`
 * says where it was: one element that cannot be read must not cost all the rest.
 */
export function collect<T>(at: Element | string, read: () => Iterable<T | undefined>): T[] {
	const found: T[] = [];
	try {
		for (const problem of read()) if (problem) found.push(problem);
	} catch (error) {
		notRead(at, error);
	}
	return found;
}

/** Keeps where something threw, once for each message: a page may hold hundreds of the same element. */
export function notRead(at: Element | string, error: unknown) {
	const why = message(error);
	const before = unread.get(why);
	if (before) before.more++;
	else unread.set(why, { at: typeof at === 'string' ? at : describe(at), more: 0 });
}

/** What threw since it was last asked, as findings. */
export function couldNotRead(): AuditFinding[] {
	const all = [...unread].map(([why, { at, more }]) => ({ rule: 'unread' as const, at, more, why }));
	unread.clear();
	return all;
}

/** The selectors of a list, split at commas outside parentheses. */
export function selectors(list: string) {
	const out: string[] = [];
	let depth = 0,
		start = 0;
	for (let i = 0; i < list.length; i++) {
		const c = list[i];
		if (c === '(') depth++;
		else if (c === ')') depth--;
		else if (c === ',' && depth === 0) {
			out.push(list.slice(start, i).trim());
			start = i + 1;
		}
	}
	out.push(list.slice(start).trim());
	return out;
}

/**
 * Every style rule the page uses now: in its sheets and imports, inside media and supports conditions
 * that hold, layers and containers as written. Another origin's sheet cannot be read and is skipped.
 */
export function styleRules(): CSSStyleRule[] {
	const found: CSSStyleRule[] = [];
	const walk = (rules: CSSRuleList) => {
		for (const rule of rules) {
			if (rule instanceof CSSStyleRule) found.push(rule);
			else if (rule instanceof CSSMediaRule) {
				if (matchMedia(rule.media.mediaText).matches) walk(rule.cssRules);
			} else if (rule instanceof CSSSupportsRule) {
				if (CSS.supports(rule.conditionText)) walk(rule.cssRules);
			} else if (rule instanceof CSSImportRule) {
				const media = rule.media.mediaText;
				if (rule.styleSheet && (!media || matchMedia(media).matches)) read(rule.styleSheet);
			} else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
		}
	};
	const read = (sheet: CSSStyleSheet) => {
		try {
			walk(sheet.cssRules);
		} catch {
			// Another origin's sheet.
		}
	};
	for (const sheet of document.styleSheets)
		if (!sheet.disabled && (!sheet.media.mediaText || matchMedia(sheet.media.mediaText).matches)) read(sheet);
	return found;
}
