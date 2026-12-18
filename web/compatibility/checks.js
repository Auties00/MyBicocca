// Self-contained functions below execute in both Playwright and WebDriver.
export function inspectPage(selector) {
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
	if (
		!r.width ||
		!r.height ||
		r.left < left - 1 ||
		r.right > left + width + 1 ||
		r.top < top - 1 ||
		r.bottom > top + height + 1
	)
		return { ...result, violation: 'Control outside visible viewport' };
	const edge = Math.min(2, r.height / 4);
	for (const point of [r.top + edge, y, r.bottom - edge]) {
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
export const pin = dialog + ' input[type="password"][data-autofocus]';
export const invalid = dialog + ' input[aria-invalid="true"]';

export function check(state) {
	if (state.violation) throw Error(JSON.stringify(state));
	return state;
}

export function widths(index, count) {
	if (!Number.isInteger(index) || !Number.isInteger(count) || index < 0 || index >= count)
		throw Error('Invalid shard');
	const start = 320 + Math.floor((index * 3521) / count);
	const end = 320 + Math.floor(((index + 1) * 3521) / count);
	return Array.from({ length: end - start }, (_, i) => start + i);
}
