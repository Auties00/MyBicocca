// What a step sees of one control and of the window: where it is, whether all of it shows, and what
// covers it. The device layer waits on it while a layout settles.
import { overflow, visibleOffset } from './dom.ts';

export interface Inspected {
	url: string;
	title: string;
	/** The visual viewport: what pinch zoom and an open keyboard leave visible. */
	left: number;
	top: number;
	width: number;
	height: number;
	scale: number;
	/** The layout viewport. */
	layoutWidth: number;
	layoutHeight: number;
	scroll: number;
	scrollWidth: number;
	clientWidth: number;
	/** The screen's orientation, or its shape where the browser has no orientation. */
	landscape: boolean;
	/** The control asked about, its middle and its edges (left, top, right, bottom). */
	selector?: string;
	x?: number;
	y?: number;
	rect?: [number, number, number, number];
	/** What is wrong: the page overflows, the control is missing, outside the visible part or covered. */
	violation?: string;
}

export function inspect(selector?: string): Inspected {
	const vv = window.visualViewport;
	const { left, top } = visibleOffset(vv, { x: scrollX, y: scrollY });
	const width = vv?.width || innerWidth,
		height = vv?.height || innerHeight;
	const html = document.documentElement;
	const orientation = screen.orientation?.type;
	const state: Inspected = {
		url: location.href,
		title: document.title,
		left,
		top,
		width,
		height,
		scale: vv?.scale || 1,
		layoutWidth: innerWidth,
		layoutHeight: innerHeight,
		scroll: scrollY,
		scrollWidth: html.scrollWidth,
		clientWidth: html.clientWidth,
		landscape: orientation ? orientation.startsWith('landscape') : screen.width > screen.height
	};
	if (overflow()) return { ...state, violation: 'Horizontal page overflow' };
	if (!selector) return state;
	const element = document.querySelector(selector);
	if (!element) return { ...state, violation: 'Missing ' + selector };
	const r = element.getBoundingClientRect();
	const x = r.left + r.width / 2,
		y = r.top + r.height / 2;
	const found: Inspected = { ...state, selector, x, y, rect: [r.left, r.top, r.right, r.bottom] };
	// Enlarged, the window may be narrower than the control: the middle is what is pressed.
	const zoomed = width < html.clientWidth - 2;
	const [from, to] = zoomed ? [x - 14, x + 14] : [r.left, r.right];
	if (
		!r.width ||
		!r.height ||
		from < left - 1 ||
		to > left + width + 1 ||
		r.top < top - 1 ||
		r.bottom > top + height + 1
	)
		return { ...found, violation: 'Control outside visible viewport' };
	const edge = Math.min(2, r.height / 4);
	// A bar may cover what lies between the middle and an edge. A tall control (an event's card) only
	// needs a finger's height around its middle: a sliver of it under a bar takes no press away.
	const quarter = r.height / 4;
	const points =
		r.height > 88
			? [y - 22, y, y + 22]
			: [r.top + edge, y - quarter, y, y + quarter, r.bottom - edge];
	for (const point of points) {
		const hit = document.elementFromPoint(x, point);
		if (!hit || !element.contains(hit))
			return {
				...found,
				violation:
					'Control covered by ' +
					(hit ? hit.tagName + ' ' + (hit.getAttribute('class') ?? '') : 'nothing')
			};
	}
	return found;
}
