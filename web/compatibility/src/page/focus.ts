// The focus around layers: it moves into a layer as it opens, Tab keeps it inside, it returns to the
// control that opened the layer when it closes, and wherever it is, its ring shows.
import { TARGET } from './contract.ts';
import { describe, documents, drawnElsewhere, popped, selectors, shown, styleOf, styleRules, topLayer } from './dom.ts';
import { depth } from './layers.ts';

const OPENER = 'data-ci-opener';
/** A control pressed on the way to the opener, valued by how many layers were open before it. */
const TRIGGER = 'data-ci-trigger';
/** The layer the opener was in, once `markOpener` found it there. */
const OPENER_LAYER = 'data-ci-opener-layer';

/** The guards at each end of the app's modal dialogs (lib/ui/tabWrap.ts): a way round, not a stop. */
const TAB_GUARD = 'data-tab-guard';
/** What the keyboard reaches with Tab. */
const TABBABLE =
	'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),' +
	`textarea:not([disabled]),summary,[contenteditable="true"],[tabindex]:not([tabindex="-1"]):not([${TAB_GUARD}])`;

/**
 * Remembers the control `seek` last marked as the opener of the layer it is about to open. Call it
 * before pressing that control. False when nothing is marked.
 */
export function markOpener(): boolean {
	for (const mark of [OPENER, OPENER_LAYER])
		for (const old of document.querySelectorAll('[' + mark + ']')) old.removeAttribute(mark);
	const control = document.querySelector('[' + TARGET + ']');
	control?.setAttribute(OPENER, '');
	// An opener in a menu or popover: the control pressed to open that layer (the last one pressed
	// while one layer fewer was open) is kept as its trigger; every other mark goes.
	const top = topLayer();
	const layer = control && top?.element.contains(control) ? top.element : null;
	layer?.setAttribute(OPENER_LAYER, '');
	const below = String(depth() - 1);
	for (const e of document.querySelectorAll('[' + TRIGGER + ']'))
		if (!layer || e.getAttribute(TRIGGER) !== below || layer.contains(e)) e.removeAttribute(TRIGGER);
	return !!control;
}

/**
 * After the press: the opener is the control that was pressed. `seek` looks again for every press, and of
 * several controls of one name takes the one in reach then: another than `markOpener` saw where a sheet was
 * still sliding in ("Altre azioni per Lezioni" stands in the calendars' sheet once for each calendar;
 * Firefox on Android 9 and 10, CI runs 51976516744, 52091081027 and 52122564327). Says so, or null. Only for
 * one of the same name, and only for the one `seek` marked, the one meant: what a finger reached instead of it
 * is never the opener, and the focus on it still fails.
 */
export function openerPressed(): string | null {
	const pressed = document.querySelector('[' + TARGET + ']');
	const opener = document.querySelector('[' + OPENER + ']');
	const name = (e: Element) => (e.getAttribute('aria-label') || e.textContent!).replace(/\s+/g, ' ').trim();
	if (!pressed || !opener || pressed === opener || name(pressed) !== name(opener)) return null;
	opener.removeAttribute(OPENER);
	pressed.setAttribute(OPENER, '');
	return `Another ${describe(pressed)} was pressed than the one first found: the focus is to return to the one pressed`;
}

/**
 * Remembers the control `seek` marked last, just pressed on the way to a layer's opener, with how
 * many layers were open before the press. Later presses at that depth or above replace it: what
 * opened a layer is the last press made beneath it.
 */
export function markTrigger(before: number): boolean {
	for (const old of document.querySelectorAll('[' + TRIGGER + ']'))
		if (Number(old.getAttribute(TRIGGER)) >= before) old.removeAttribute(TRIGGER);
	const control = document.querySelector('[' + TARGET + ']');
	control?.setAttribute(TRIGGER, String(before));
	return !!control;
}

/** A visible outline or shadow on one element or pseudo-element, in words; null when there is none. */
function ringOn(e: Element, pseudo?: string): string | null {
	const style = styleOf(e, pseudo);
	const where = describe(e) + (pseudo ?? '');
	const width = parseFloat(style.outlineWidth) || 0;
	if (style.outlineStyle !== 'none' && width >= 1 && !/rgba\(.*,\s*0\)|transparent/.test(style.outlineColor))
		return `outline ${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor} on ${where}`;
	if (ringShadow(style.boxShadow)) return `box-shadow ${style.boxShadow} on ${where}`;
	return null;
}

/**
 * Whether a box-shadow draws a ring (no offset, a spread of a pixel or more) rather than the
 * elevation a card or button always has.
 */
function ringShadow(shadow: string) {
	if (!shadow || shadow === 'none') return false;
	// Computed shadows are listed as `<colour> <x> <y> <blur> <spread> [inset]`, split at top-level commas.
	for (const one of shadow.split(/,(?![^(]*\))/)) {
		if (/rgba\([^)]*,\s*0\)|transparent/.test(one)) continue;
		const [x, y, , spread] = (one.match(/-?[\d.]+px/g) ?? []).map(parseFloat);
		if (x === 0 && y === 0 && (spread ?? 0) >= 1) return true;
	}
	return false;
}

/** Declarations that can draw a focus ring. */
const RING = /^(outline|box-shadow|border)/;
/**
 * The kind of ring a declaration puts there, of the two `ringOn` reads. Not `none`, nor a width, colour or
 * offset alone; a value still in its `var()` reads as empty, and counts.
 */
function puts(style: CSSStyleDeclaration, property: string) {
	const kind = property === 'outline-style' ? 'outline' : property === 'box-shadow' ? property : null;
	return kind && !/^(none|initial|unset|revert|revert-layer)$/.test(style.getPropertyValue(property)) ? kind : null;
}

/**
 * The elements and pseudo-elements a rule that depends on the focus (`:focus`, `:focus-visible`,
 * `:focus-within`) styles now with a ring-drawing declaration, as `element` or `element::after`, with
 * the kinds of ring such rules put there.
 */
function focusStyled(candidates: Element[]) {
	const styled = new Map<Element, Map<string | undefined, Set<string>>>();
	for (const rule of styleRules()) {
		if (!rule.selectorText.includes(':focus')) continue;
		const style = rule.style;
		let draws = false;
		const kinds: string[] = [];
		for (let i = 0; i < style.length; i++) {
			draws ||= RING.test(style[i]);
			const kind = puts(style, style[i]);
			if (kind) kinds.push(kind);
		}
		if (!draws) continue;
		for (const one of selectors(rule.selectorText)) {
			if (!one.includes(':focus')) continue;
			const pseudo = /::?(before|after)\s*$/.exec(one);
			const subject = pseudo ? one.slice(0, pseudo.index) : one;
			for (const e of candidates) {
				let hit = false;
				try {
					hit = e.matches(subject);
				} catch {
					// A selector this browser does not know styles nothing here.
				}
				if (!hit) continue;
				const on = styled.get(e) ?? new Map<string | undefined, Set<string>>();
				const part = pseudo ? '::' + pseudo[1] : undefined;
				on.set(part, new Set([...(on.get(part) ?? []), ...kinds]));
				styled.set(e, on);
			}
		}
	}
	return styled;
}

const resting = {
	/** What may hold the focus between stops without resting there: see focusState's `resting`. */
	exempt(active: Element, stops: Element[]) {
		if (stops.some((e) => e.contains(active))) return true;
		if (/^(iframe|object|embed|video|audio)$/.test(active.localName)) return true;
		if ((active as HTMLElement).isContentEditable) return true;
		if (active.scrollHeight > active.clientHeight || active.scrollWidth > active.clientWidth) {
			const { overflowX, overflowY } = getComputedStyle(active);
			if (/auto|scroll/.test(overflowX + ' ' + overflowY)) return true;
		}
		return false;
	}
};

/**
 * Where the ring of the focused element is drawn, and whether it shows:
 * - on the element itself: its outline (the browser's own ring among them), or a ring-shaped shadow
 *   a focus rule gives it;
 * - on what a focus rule styles: its pseudo-elements, the ancestors that draw the field's box (a text
 *   field's wrapper through `:focus-within`, up to three levels and not past the layer), and for a field
 *   the design draws itself, its label and what is drawn beside it.
 * A ring an element always has (a hairline shadow round a field) is not a focus ring: only what a
 * focus-dependent rule draws counts, besides the element's own outline.
 *
 * It shows only where the element matches :focus-visible, but for one: Safari's date and time fields match
 * :focus alone while one of their parts (day, month, year) has the focus, and the field's box shows its ring
 * all the same (Safari 27.3.1, in pictures and in the computed style). There a ring counts that a
 * focus-dependent rule itself puts there, and no other, the field's own outline included.
 */
function ring(active: Element, layer: Element | undefined): { visible: boolean; how: string } {
	let focusVisible = true;
	try {
		focusVisible = active.matches(':focus-visible');
	} catch {
		// Older than :focus-visible: the ring is judged by the style alone.
	}
	const dated = active instanceof HTMLInputElement && /^(date|time|datetime-local|month|week)$/.test(active.type);
	const partFocused = dated && !focusVisible;
	const found = (how: string) => ({ visible: focusVisible || partFocused, how: (focusVisible ? '' : 'not :focus-visible, ') + how });
	// Chromium's date and time fields: Shift+Tab enters on the calendar button, inside the field's own shadow
	// tree, where the field matches neither :focus nor :focus-visible and the browser rings the button itself
	// (seen in Edge's pictures).
	if (dated) {
		let inPicker = false;
		try {
			inPicker = !active.matches(':focus');
		} catch {
			// Older than :focus in this form: judged by the style below.
		}
		if (inPicker) return { visible: true, how: "the browser's own ring on the calendar button of " + describe(active) };
	}
	const own = styleOf(active);
	const width = parseFloat(own.outlineWidth) || 0;
	// A ring is drawn with its element: a field the design draws itself, faded out over its card, shows none.
	const unseen = drawnElsewhere(active);
	if (!unseen && !partFocused && own.outlineStyle !== 'none' && width >= 1 && !/rgba\(.*,\s*0\)|transparent/.test(own.outlineColor))
		return found(`outline ${own.outlineWidth} ${own.outlineStyle} ${own.outlineColor} on ${describe(active)}`);
	const candidates: Element[] = unseen ? [] : [active];
	for (let p = active.parentElement, i = 0; p && i < 3 && p !== document.body; p = p.parentElement, i++) {
		candidates.push(p);
		if (p === layer) break;
	}
	if (unseen) {
		const field = active as HTMLInputElement;
		candidates.push(...(field.labels ? [...field.labels] : []));
		if (active.nextElementSibling) candidates.push(active.nextElementSibling);
	}
	const styled = focusStyled(candidates);
	for (const e of candidates)
		for (const [pseudo, kinds] of styled.get(e) ?? []) {
			const how = ringOn(e, pseudo);
			if (how && (!partFocused || kinds.has(how.split(' ')[0]))) return found(how);
		}
	return { visible: false, how: 'no focus ring on ' + describe(active) + ' or what draws it' };
}

/** The most room between a tooltip and its control, in px: the app leaves 8. */
const TOOLTIP_ROOM = 12;

/**
 * The tooltip of the focused control, in words, and whether it stands next to the control: beside it or
 * above or below it, within `TOOLTIP_ROOM`, not over it. Null when none is drawn, or when the one that shows
 * is another control's (a mouse resting on it). A browser that drops the property that places it leaves
 * it in the window's corner.
 */
export function focusTooltip(): { next: boolean; how: string } | null {
	const tip = document.querySelector('[role=tooltip]');
	const e = document.activeElement;
	if (!tip?.getClientRects().length || !e || e === document.body || e === document.documentElement) return null;
	const text = tip.textContent!.trim();
	const own = e.getAttribute('aria-label')?.trim() || e.textContent!.trim();
	const describes = (e.getAttribute('aria-describedby') ?? '').split(/\s+/).includes(tip.id);
	// The tooltip says the control's name (with its shortcut after it), or describes it.
	if (!describes && !(own && text.startsWith(own))) return null;
	const a = tip.getBoundingClientRect();
	const b = e.getBoundingClientRect();
	// Along each axis the room between the two; below 0 where they overlap on it.
	const room = Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
	return {
		next: room >= -1 && room <= TOOLTIP_ROOM,
		how: `"${text}" at ${Math.round(a.left)}, ${Math.round(a.top)} for ${describe(e)} at ${Math.round(b.left)}, ${Math.round(b.top)}`
	};
}

/** Whether the focus is on the opener: the control itself, inside it, or the field of its label. */
function onOpener(opener: Element, active: Element) {
	if (opener === active || opener.contains(active)) return true;
	// A label pressed for its field, or a part of a label (the picture of a switch): the label's field,
	// or anything else in that label, has the focus.
	const label = opener.closest('label');
	return !!label && (label.control === active || label.contains(active));
}

/**
 * Whether the focus is on the trigger of the menu or popover the opener was in, with that layer closed
 * and the opener gone with it: the opener can hold no focus then, and its trigger stands for it, as
 * the ARIA menu pattern returns the focus to a closed menu's button.
 */
function onTrigger(opener: Element | null, active: Element) {
	const trigger = document.querySelector('[' + TRIGGER + ']');
	if (!trigger || !onOpener(trigger, active)) return false;
	const layer = document.querySelector('[' + OPENER_LAYER + ']');
	const closed = !layer || !(popped(layer) || layer.matches('dialog[open]'));
	return closed && (!opener || !shown(opener));
}

let keys = 0;
const listened = new WeakSet<Document>();
function listen(doc: Document) {
	if (listened.has(doc)) return;
	listened.add(doc);
	(doc === document ? window : doc).addEventListener('keydown', () => void keys++, { capture: true, passive: true });
}
listen(document);

/**
 * How many keys this page has had, for a suite that asks where the focus went after one (focusWalk.ts `heard`). Those
 * of its frames too, from the first ask on: a frame may run no script of ours (the sign-in page the relay mirrors).
 */
export function keysSeen(): number {
	for (const doc of documents()) listen(doc);
	return keys;
}

/**
 * The focus as the layer checks see it: the top layer, the focused element, whether it is inside the
 * layer, on the opener `markOpener` remembered, or on the trigger of the closed menu that opener was
 * in, whether its ring shows, and the stops Tab has in the layer (or the page): how many, their names,
 * and which one has the focus.
 */
export function focusState() {
	const top = topLayer();
	const active = document.activeElement;
	const none = !active || active === document.body || active === document.documentElement;
	const opener = document.querySelector('[' + OPENER + ']');
	const scope = top?.element ?? document.body;
	const tabbable = [...scope.querySelectorAll<HTMLElement>(TABBABLE)].filter(
		(e) => e.tabIndex >= 0 && (shown(e) || (drawnElsewhere(e) && !e.closest('[inert],[hidden],dialog:not([open])')))
	);
	// A group of radios is one stop: its first radio stands for it, and any radio of it is on it.
	const groups = new Set<string>();
	const group = (e: Element) => {
		const radio = e as HTMLInputElement;
		return radio.type === 'radio' && radio.name ? radio.name : null;
	};
	const list = tabbable.filter((e) => {
		const name = group(e);
		if (!name) return true;
		if (groups.has(name)) return false;
		groups.add(name);
		return true;
	});
	const stops = list.length;
	const at = none ? -1 : list.findIndex((e) => e === active || (group(e) !== null && group(e) === group(active!) && e.closest('form') === active!.closest('form')));
	const inside = !none && !!top && top.element.contains(active);
	return {
		layer: top?.kind ?? null,
		active: none ? null : describe(active),
		inside,
		/**
		 * Whether the focus rests inside the layer on something Tab does not stop on: not the layer itself,
		 * a stop or what is in one, an area that scrolls (Firefox stops there), a frame or a player.
		 */
		resting: inside && active !== top!.element && at < 0 && !resting.exempt(active!, list),
		opener: !none && !!opener && onOpener(opener, active),
		trigger: !none && onTrigger(opener, active),
		ring: none ? { visible: false, how: 'nothing has the focus' } : ring(active, top?.element),
		stops,
		/** Which of the stops has the focus, in document order (Tab's order without positive tabindex); null for none. */
		stop: at < 0 ? null : at,
		/** Each stop, described, in that order: for naming the stops a walk never reached. */
		names: list.map((e) => describe(e)),
		/** Which of them are links: Vivaldi's Tab passes over those (suite/focusWalk.ts). */
		links: list.flatMap((e, at) => (e.matches('a[href], area[href]') ? [at] : [])),
		/** Whether the document has the focus at all: not while the browser's own interface holds it. */
		pageFocused: document.hasFocus(),
		/** Whether the focus is in the field of a saved password, not a new one's or a PIN's: see `secondEscape` (suite/focusWalk.ts). */
		password: active instanceof HTMLInputElement && active.type === 'password' && active.autocomplete.endsWith('current-password')
	};
}
