// The focus around layers: it moves into a layer as it opens, Tab keeps it inside, it returns to the
// control that opened the layer when it closes, and wherever it is, its ring shows.
import { TARGET } from './contract.ts';
import { describe, drawnElsewhere, shown, styleOf, topLayer } from './dom.ts';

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

/**
 * Where the ring of the focused element is drawn: on it, on its pseudo-elements, or, for a field the
 * design draws itself, on its label or on what is drawn beside it.
 */
function ring(active: Element): { visible: boolean; how: string } {
	let focusVisible = true;
	try {
		focusVisible = active.matches(':focus-visible');
	} catch {
		// Older than :focus-visible: the ring is judged by the style alone.
	}
	const places: Element[] = [active];
	if (drawnElsewhere(active)) {
		const field = active as HTMLInputElement;
		places.push(...(field.labels ? [...field.labels] : []));
		if (active.nextElementSibling) places.push(active.nextElementSibling);
		if (active.parentElement) places.push(active.parentElement);
	}
	for (const e of places)
		for (const pseudo of [undefined, '::before', '::after']) {
			const how = ringOn(e, pseudo);
			if (how) return { visible: focusVisible, how: (focusVisible ? '' : 'not :focus-visible, ') + how };
		}
	return { visible: false, how: 'no outline or shadow on ' + describe(active) };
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
		opener:
			!none &&
			!!opener &&
			(opener === active ||
				opener.contains(active) ||
				// The label of a field the design draws itself was pressed: the field has the focus.
				(opener as HTMLLabelElement).control === active),
		ring: none ? { visible: false, how: 'nothing has the focus' } : ring(active),
		stops
	};
}
