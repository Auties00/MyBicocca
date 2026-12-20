// The focus around layers: it moves into a layer as it opens, Tab keeps it inside, it returns to the
// control that opened the layer when it closes, and wherever it is, its ring shows.
import { TARGET } from './contract.ts';
import { describe, drawnElsewhere, selectors, shown, styleOf, styleRules, topLayer } from './dom.ts';

const OPENER = 'data-ci-opener';

/** What the keyboard reaches with Tab. */
const TABBABLE =
	'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),' +
	'textarea:not([disabled]),summary,[contenteditable="true"],[tabindex]:not([tabindex="-1"])';

/**
 * Remembers the control `seek` last marked as the opener of the layer it is about to open. Call it
 * before pressing that control. False when nothing is marked.
 */
export function markOpener(): boolean {
	for (const old of document.querySelectorAll('[' + OPENER + ']')) old.removeAttribute(OPENER);
	const control = document.querySelector('[' + TARGET + ']');
	control?.setAttribute(OPENER, '');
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
 * The elements and pseudo-elements a rule that depends on the focus (`:focus`, `:focus-visible`,
 * `:focus-within`) styles now with a ring-drawing declaration, as `element` or `element::after`.
 */
function focusStyled(candidates: Element[]) {
	const styled = new Map<Element, Set<string | undefined>>();
	for (const rule of styleRules()) {
		if (!rule.selectorText.includes(':focus')) continue;
		const style = rule.style;
		let draws = false;
		for (let i = 0; i < style.length && !draws; i++) draws = RING.test(style[i]);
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
				const on = styled.get(e) ?? new Set<string | undefined>();
				on.add(pseudo ? '::' + pseudo[1] : undefined);
				styled.set(e, on);
			}
		}
	}
	return styled;
}

/**
 * Where the ring of the focused element is drawn, and whether it shows:
 * - on the element itself: its outline (the browser's own ring among them), or a ring-shaped shadow
 *   a focus rule gives it;
 * - on what a focus rule styles: its pseudo-elements, the ancestors that draw the field's box (a text
 *   field's wrapper through `:focus-within`, up to three levels and not past the layer), and for a field
 *   the design draws itself, its label and what is drawn beside it.
 * A ring an element always has (a hairline shadow round a field) is not a focus ring: only what a
 * focus-dependent rule draws counts, besides the element's own outline.
 */
function ring(active: Element, layer: Element | undefined): { visible: boolean; how: string } {
	let focusVisible = true;
	try {
		focusVisible = active.matches(':focus-visible');
	} catch {
		// Older than :focus-visible: the ring is judged by the style alone.
	}
	const found = (how: string) => ({ visible: focusVisible, how: (focusVisible ? '' : 'not :focus-visible, ') + how });
	const own = styleOf(active);
	const width = parseFloat(own.outlineWidth) || 0;
	if (own.outlineStyle !== 'none' && width >= 1 && !/rgba\(.*,\s*0\)|transparent/.test(own.outlineColor))
		return found(`outline ${own.outlineWidth} ${own.outlineStyle} ${own.outlineColor} on ${describe(active)}`);
	const candidates: Element[] = [active];
	for (let p = active.parentElement, i = 0; p && i < 3 && p !== document.body; p = p.parentElement, i++) {
		candidates.push(p);
		if (p === layer) break;
	}
	if (drawnElsewhere(active)) {
		const field = active as HTMLInputElement;
		candidates.push(...(field.labels ? [...field.labels] : []));
		if (active.nextElementSibling) candidates.push(active.nextElementSibling);
	}
	const styled = focusStyled(candidates);
	for (const e of candidates)
		for (const pseudo of styled.get(e) ?? []) {
			const how = ringOn(e, pseudo);
			if (how) return found(how);
		}
	return { visible: false, how: 'no focus ring on ' + describe(active) + ' or what draws it' };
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
 * The focus as the layer checks see it: the top layer, the focused element, whether it is inside the
 * layer or on the opener `markOpener` remembered, whether its ring shows, and how many stops Tab has
 * in the layer (or the page).
 */
export function focusState() {
	const top = topLayer();
	const active = document.activeElement;
	const none = !active || active === document.body || active === document.documentElement;
	const opener = document.querySelector('[' + OPENER + ']');
	const scope = top?.element ?? document.body;
	const tabbable = [...scope.querySelectorAll<HTMLElement>(TABBABLE)].filter(
		(e) => e.tabIndex >= 0 && (shown(e) || (drawnElsewhere(e) && !e.closest('[inert],[hidden]')))
	);
	// A group of radios is one stop.
	const groups = new Set<string>();
	const stops = tabbable.filter((e) => {
		const radio = e as HTMLInputElement;
		if (radio.type !== 'radio' || !radio.name) return true;
		if (groups.has(radio.name)) return false;
		groups.add(radio.name);
		return true;
	}).length;
	return {
		layer: top?.kind ?? null,
		active: none ? null : describe(active),
		inside: !none && !!top && top.element.contains(active),
		opener: !none && !!opener && onOpener(opener, active),
		ring: none ? { visible: false, how: 'nothing has the focus' } : ring(active, top?.element),
		stops
	};
}
