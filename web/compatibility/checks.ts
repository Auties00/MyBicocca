// Self-contained: these run inside the page.
export function inspectPage(selector?: string) {
	const vv = window.visualViewport;
	const left = vv?.offsetLeft || 0,
		top = vv?.offsetTop || 0;
	const width = vv?.width || innerWidth,
		height = vv?.height || innerHeight;
	const state = {
		url: location.href,
		left,
		top,
		width,
		height,
		scale: vv?.scale || 1,
		scrollWidth: document.documentElement.scrollWidth,
		clientWidth: document.documentElement.clientWidth
	};
	if (state.scrollWidth > state.clientWidth + 1)
		return { ...state, violation: 'Horizontal page overflow' };
	if (!selector) return state;
	const element = document.querySelector(selector);
	if (!element) return { ...state, violation: 'Missing ' + selector };
	const r = element.getBoundingClientRect();
	const x = r.left + r.width / 2,
		y = r.top + r.height / 2;
	const result = { ...state, selector, x, y, rect: [r.left, r.top, r.right, r.bottom] };
	// Enlarged, the window may be narrower than the control: the middle is what is pressed.
	const zoomed = width < document.documentElement.clientWidth - 2;
	const [from, to] = zoomed ? [x - 14, x + 14] : [r.left, r.right];
	if (
		!r.width ||
		!r.height ||
		from < left - 1 ||
		to > left + width + 1 ||
		r.top < top - 1 ||
		r.bottom > top + height + 1
	)
		return { ...result, violation: 'Control outside visible viewport' };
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
			return { ...result, violation: 'Control covered by ' + hit?.tagName + ' ' + hit?.className };
	}
	return result;
}
export const openPin = '[name="app-lock"]:not(:checked) + .art';
export const dialog = 'dialog[open]';
export const submit = dialog + ' footer button[type="submit"]';
export const cancel = dialog + ' footer button:first-child';
export const pin = dialog + ' input[data-autofocus]';
export const invalid = dialog + ' input[aria-invalid="true"]';

export function check<T extends { violation?: string }>(state: T) {
	if (state.violation) throw Error(JSON.stringify(state));
	return state;
}
