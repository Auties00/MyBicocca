import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('./CalendarList.svelte', import.meta.url), 'utf8');

/** The page's mark for its main pointer, which the browser's own answer gives it (app.html). */
const MARKED = /^:global\(:where\(html\[data-pointer='(\w+)'\]\)\) /;

/** What the last rule for `selector` in use says of `property`, for a device that answers `device` to media queries. */
function said(selector: string, property: string, device: readonly string[]) {
	const css = source.slice(source.indexOf('<style>') + 7).replaceAll(/\/\*[^]*?\*\//g, '');
	let value: string | undefined;
	let holds = true;
	for (const [whole, head, body] of css.matchAll(/([^{}]*)(?:\{([^{}]*)(?=\})\}|\{|\})/g)) {
		if (body === undefined) {
			/* A list of queries holds where one does, and that one where all its features do. */
			holds =
				!whole.endsWith('{') ||
				head
					.replace('@media', '')
					.split(',')
					.some((query) =>
						query.split(' and ').every((feature) => device.includes(feature.trim()))
					);
			continue;
		}
		const meant = head.split(',').some((one) => {
			const pointer = MARKED.exec(one.trim())?.[1];
			if (pointer && !device.includes(`(pointer: ${pointer})`)) return false;
			return one.trim().replace(MARKED, '') === selector;
		});
		if (!holds || !meant) continue;
		value = new RegExp(`(?:^|\\s)${property}: ([^;]+);`).exec(body)?.[1] ?? value;
	}
	return value;
}

const MOUSE = ['(hover: hover)', '(pointer: fine)', '(any-pointer: fine)'];

it.each([
	['a mouse alone', MOUSE, '0', undefined],
	['a tablet that claims a mouse', [...MOUSE, '(any-pointer: coarse)'], '1', 'none'],
	[
		'a touch screen that says it hovers',
		['(hover: hover)', '(pointer: coarse)', '(any-pointer: coarse)'],
		'1',
		'none'
	]
])("the side list's menus wait for the pointer only on %s", (_, device, opacity, count) => {
	expect(said('.side .row .more', 'opacity', device)).toBe(opacity);
	expect(said('.count', 'display', device)).toBe(count);
});

it('shows them where the screen takes a finger and the browser tells of a mouse alone', () => {
	expect(source).toContain('const takesFinger = navigator.maxTouchPoints > 0;');
	expect(source).toContain("class={['list', variant, { finger: takesFinger }]}");
	expect(said('.side.finger .row .more', 'opacity', MOUSE)).toBe('1');
	expect(said('.finger .count', 'display', MOUSE)).toBe('none');
});
