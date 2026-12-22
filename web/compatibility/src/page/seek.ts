// Finding the control a step is about, as a person would, and marking it for native taps.
import { MARKERS, TARGET, type Rect, type Sought, type Viewport, type Within } from './contract.ts';
import { describe, documents, frameOffset, frames, pressedFor, reveal, styleOf, viewport, within, type Control } from './dom.ts';

/** The attribute on the marks `paint` draws. */
const MARKER = 'data-ci-marker';
/** Where `paint` keeps the style attribute of the element it changed, for `erase`. */
const KEPT = 'data-ci-style';
/** Elements that hold no marks of their own: the marks go in their parent, over their box. */
const FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IMG', 'CANVAS', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED']);

/** The control `seek` marked, if it is still in the document or one of its frames. */
export function marked() {
	for (const doc of documents()) {
		const found = doc.querySelector<HTMLElement>('[' + TARGET + ']');
		if (found) return found;
	}
	return null;
}

/** Whether a popover is shown where the browser knows `:popover-open`. */
function openPopover(e: Element) {
	try {
		return e.matches(':popover-open') && CSS.supports('selector(:popover-open)');
	} catch {
		// An older browser: the selector itself is an error.
		return false;
	}
}

/**
 * What keeps a person from pressing this element, or nothing when it (or the label of a field the
 * design draws itself) can be seen and reached.
 */
function unpressable(e: Control): string | undefined {
	const target = pressedFor(e);
	const box = target.getBoundingClientRect();
	if (e !== document.documentElement && (box.width < 1 || box.height < 1))
		return `no box (${Math.round(box.width)}x${Math.round(box.height)})`;
	const visibility = styleOf(target).visibility;
	if (visibility !== 'visible') return 'visibility ' + visibility;
	const inert = target.closest('[inert]');
	if (inert) return 'inert in ' + describe(inert);
	// A bar that fades in later holds a second, invisible copy of some controls.
	if (styleOf(target).pointerEvents === 'none') return 'pointer-events none';
	// Whether a box between the control and the element reached scrolls: what it holds can be
	// scrolled into view, inside a fixed dialog too.
	let scroller = false;
	for (let p: HTMLElement | null = target; p; p = p.parentElement) {
		const style = styleOf(p);
		// Firefox paints an open popover and goes on reporting the opacity it faded in from. Where the
		// browser knows :popover-open it is shown. Elsewhere the report is what tells a menu that
		// opened invisible.
		if (style.opacity === '0' && !openPopover(p)) return 'opacity 0 on ' + describe(p);
		// A fixed bar waiting outside the window cannot be scrolled to either. A control a fixed
		// dialog's own scrolling took above the window can: its title and close button scroll with
		// the form in a low window (a phone on its side).
		if (style.position === 'fixed' && box.bottom <= 0 && !scroller) return `above the window in fixed ${describe(p)}`;
		if (p !== target && /auto|scroll/.test(style.overflowY) && p.scrollHeight > p.clientHeight) scroller = true;
	}
	// Inside a collapsed section the boxes remain but nothing is drawn. Before Chrome 105 there is no
	// checkVisibility: what is hidden until found is looked for by hand.
	if (target.checkVisibility && !target.checkVisibility()) return 'not drawn (checkVisibility)';
	const hidden = target.parentElement?.closest('[hidden]');
	if (hidden) return 'hidden in ' + describe(hidden);
	for (let p = target.parentElement; p; p = p.parentElement)
		if (styleOf(p).contentVisibility === 'hidden') return 'content-visibility hidden on ' + describe(p);
	return undefined;
}

/**
 * What a person would press for this element: the element, or the label of a field the design draws
 * itself. Null when nothing of it can be seen or reached.
 */
function pressable(e: Control): HTMLElement | null {
	return unpressable(e) === undefined ? pressedFor(e) : null;
}

/** The documents `within` names (contract.ts: Within). */
function searched(where: Within | undefined): Document[] {
	if (where === 'page') return [document];
	const all = documents();
	if (where === undefined) return all;
	const named = new Set<Element>(document.querySelectorAll(where));
	return all.filter((doc) => {
		const frame = doc.defaultView?.frameElement;
		return !!frame && named.has(frame);
	});
}

/**
 * Finds the control a person would press, and marks it. By default the page's own document is searched
 * first, and a control only a same-origin frame of it holds (a mirrored sign-in page) is found there;
 * `within` narrows that to the page, or to the frames it selects. Busy while a view transition runs.
 */
export function seek(what: { css: string; text?: string; within?: Within }): Sought {
	for (const doc of documents()) for (const old of doc.querySelectorAll('[' + TARGET + ']')) old.removeAttribute(TARGET);
	if (transitioning()) return 'busy';
	let sought: Sought = 'missing';
	for (const doc of searched(what.within)) {
		sought = seekIn(doc, what);
		if (sought !== 'missing') return sought;
	}
	return sought;
}

/**
 * Why `seek` finds nothing to press for `what` in a document where the selector matches: each match
 * (the first few) and what keeps it from a press. Empty when nothing matches at all.
 */
export function unseen(what: { css: string; text?: string; within?: Within }): string {
	const wanted = what.text?.toLocaleLowerCase();
	const why: string[] = [];
	let matches = 0;
	for (const doc of searched(what.within))
		for (const e of doc.querySelectorAll<Control>(what.css)) {
			const label = (e.getAttribute('aria-label') || '') + ' ' + (e.textContent || '');
			if (wanted && !label.replace(/\s+/g, ' ').toLocaleLowerCase().includes(wanted)) continue;
			matches++;
			if (why.length < 3) why.push(describe(e) + ': ' + (unpressable(e) ?? (e.disabled ? 'disabled' : 'pressable now')));
		}
	return matches ? `${matches} matching, ${why.join('; ')}` : '';
}

function seekIn(doc: Document, what: { css: string; text?: string }): Sought {
	const wanted = what.text?.toLocaleLowerCase();
	const found: HTMLElement[] = [];
	let unavailable: 'disabled' | 'busy' | undefined;
	for (const e of doc.querySelectorAll<Control>(what.css)) {
		const label = (e.getAttribute('aria-label') || '') + ' ' + (e.textContent || '');
		if (wanted && !label.replace(/\s+/g, ' ').toLocaleLowerCase().includes(wanted)) continue;
		const target = pressable(e);
		if (!target) continue;
		if (e.disabled) {
			unavailable = 'disabled';
			continue;
		}
		// A control busy with what it started (its spinner showing) takes no press until it is done.
		if (e.getAttribute('aria-busy') === 'true') {
			unavailable ??= 'busy';
			continue;
		}
		found.push(target);
	}
	if (!found.length) return unavailable ?? 'missing';
	// Some controls have a twin parked out of sight, in a bar that slides in as the page scrolls. A
	// person presses the one in reach, and scrolls only when there is none.
	const scrolled = (target: HTMLElement) => {
		reveal(target, 'center', 'nearest');
		return within(target);
	};
	const one = (found.length > 1 && (found.find(within) || found.find(scrolled))) || found[0];
	// A banner or bar over the only one: a person scrolls it clear first. Only then: a bar that follows
	// the scroll can come over a control scrolled to for nothing.
	if (found.length === 1 && !within(one)) scrolled(one);
	one.setAttribute(TARGET, '');
	return 'found';
}

/**
 * Whether a view transition is running (a theme revealed as a growing circle): the page under it takes
 * no presses until it ends, as a person sees. Its animations run on `::view-transition` pseudo-elements.
 */
export function transitioning(): boolean {
	try {
		return document
			.getAnimations()
			.some((a) => ((a.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith('::view-transition'));
	} catch {
		return false;
	}
}

/** The marked control's box, or null while there is none or a view transition covers the page. */
export function target(): { rect: Rect; viewport: Viewport } | null {
	const e = marked();
	if (!e || transitioning()) return null;
	const r = e.getBoundingClientRect();
	const at = frameOffset(e);
	return { rect: { x: r.x + at.x, y: r.y + at.y, width: r.width, height: r.height }, viewport: viewport() };
}

/**
 * Draws the three marks on the marked control, top to bottom in MARKERS' order, inside the control so
 * that its clipping and the top layer apply to them too.
 */
export async function paint(): Promise<void> {
	const control = marked();
	if (!control) throw Error('Nothing is marked: seek a control first');
	erase();
	const field = FIELDS.has(control.tagName);
	const holder = field ? control.parentElement : control;
	if (!holder) throw Error('The marked field has no parent to hold the marks');
	// Only the attribute is touched, never the style object: Blink writes back an emptied style object
	// as `style=""` after the attribute was removed.
	const own = holder.getAttribute('style') ?? '';
	holder.setAttribute(KEPT, own);
	if (styleOf(holder).position === 'static')
		holder.setAttribute('style', (own.trim() ? own.replace(/;?\s*$/, ';') : '') + 'position:relative');
	// A field holds no marks of its own: they go in its parent, over the field's own box, which in a
	// tall parent is not the parent's middle.
	const box = control.getBoundingClientRect(),
		around = holder.getBoundingClientRect();
	const y = (offset: number) =>
		field ? box.top - around.top - holder.clientTop + holder.scrollTop + offset + 'px' : null;
	const left = field
		? box.left - around.left - holder.clientLeft + holder.scrollLeft + box.width / 2 + 'px'
		: '50%';
	// What of the control shows: the boxes that clip it (a timeline that scrolls) and the visible part
	// of the window (an open keyboard, a control half out of it). A mark outside it is not drawn.
	let seen = [box.top, box.bottom];
	for (let p = control.parentElement; p; p = p.parentElement)
		if (styleOf(p).overflow !== 'visible') {
			const r = p.getBoundingClientRect();
			seen = [Math.max(seen[0], r.top), Math.min(seen[1], r.bottom)];
		}
	// In a frame's coordinates where the control is in one.
	const visual = viewport().visual;
	const top = visual.offsetTop - frameOffset(control).y;
	seen = [Math.max(seen[0], top), Math.min(seen[1], top + visual.height)];
	// A tall control (an event's card), or one partly hidden, is pressed around the middle of what of it
	// shows; a mark on a cut edge is only half there.
	const tall = !field && box.height > 88;
	const partly = seen[0] > box.top + 0.5 || seen[1] < box.bottom - 0.5;
	const middle = (seen[0] + seen[1]) / 2 - box.top;
	const spread = Math.max(8, Math.min(22, (seen[1] - seen[0]) / 2 - 10));
	const nearMiddle = [middle - spread, middle, middle + spread];
	const offsets = tall || partly ? nearMiddle : [4, box.height / 2, box.height - 4];
	const css = tall || partly ? nearMiddle.map((n) => n + 'px') : ['4px', '50%', 'calc(100% - 4px)'];
	const tops = offsets.map((offset, i) => y(offset) ?? css[i]);
	MARKERS.forEach((color, i) => {
		const mark = holder.ownerDocument.createElement('span');
		mark.setAttribute(MARKER, '');
		mark.setAttribute('aria-hidden', 'true');
		mark.style.cssText =
			'display:block;position:absolute;z-index:2147483647;pointer-events:none;margin:0;padding:0;' +
			'border:0;opacity:1;filter:none;transform:translate(-50%,-50%);width:10px;left:' +
			left +
			// Well inside a tall card a hairline across it (the time now) takes too little to matter.
			';height:' +
			(tall ? '12px' : 'min(6px,18%)') +
			';top:' +
			tops[i] +
			';background:' +
			color;
		holder.appendChild(mark);
	});
	await frames(2);
}

/** Removes every mark and gives back the style attribute `paint` changed. Safe to call twice. */
export function erase(): void {
	for (const doc of documents()) eraseIn(doc);
}

function eraseIn(doc: Document): void {
	for (const mark of doc.querySelectorAll('[' + MARKER + ']')) mark.remove();
	for (const holder of doc.querySelectorAll<HTMLElement>('[' + KEPT + ']')) {
		const style = holder.getAttribute(KEPT);
		if (style) holder.setAttribute('style', style);
		else holder.removeAttribute('style');
		holder.removeAttribute(KEPT);
	}
}
