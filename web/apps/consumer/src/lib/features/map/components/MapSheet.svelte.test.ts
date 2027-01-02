import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stubPage } from '#lib/testing/page.ts';
import type { Detent } from '../sheetHeights.ts';

const heights = { peek: 200, half: 400, full: 700 };
let page: ReturnType<typeof stubPage>;
let shown: object;
let asked: Detent[];
let detent = $state<Detent>('peek');

beforeEach(async () => {
	page = stubPage();
	asked = [];
	detent = 'peek';
	const { default: MapSheet } = await import('./MapSheet.svelte');
	shown = mount(MapSheet, {
		target: document.body,
		props: {
			label: 'Edifici',
			get detent() {
				return detent;
			},
			whole: false,
			heights,
			visible: heights.peek,
			ondrag: () => {},
			ondetent: (next: Detent) => void asked.push((detent = next)),
			onhead: () => {},
			children: createRawSnippet(() => ({
				render: () =>
					'<div><div data-level-head><button class="chip">Didattica</button></div><a class="row">Atlas</a></div>'
			}))
		}
	});
	flushSync();
});
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

/** An event of the page at a moment, in ms; whether the sheet let it through. */
function happens(on: EventTarget, type: string, at: number, more: object = {}) {
	const event = new (page.Event as unknown as typeof Event)(type, {
		bubbles: true,
		cancelable: true
	});
	for (const [name, value] of Object.entries({ timeStamp: at, ...more }))
		Object.defineProperty(event, name, { value });
	const through = on.dispatchEvent(event);
	flushSync();
	return through;
}
const finger = (y: number) => ({ pointerId: 1, button: 0, clientY: y });
const chip = () => document.querySelector('.chip')!;
const handle = () => document.querySelector('.handle')!;

/** A finger drawn up from a chip until it ends as it does. */
function drawn(end: 'pointerup' | 'pointercancel', to: number) {
	happens(chip(), 'pointerdown', 1000, finger(500));
	happens(window, 'pointermove', 1100, finger((500 + to) / 2));
	happens(window, 'pointermove', 1300, finger(to));
	happens(window, end, 1400, finger(to));
}

it('the handle raises it', () => {
	happens(handle(), 'click', 1000);
	expect(asked).toEqual(['half']);
});

it('the click a drag ends in does nothing, late too', () => {
	drawn('pointerup', 300);
	const [raised] = asked;
	expect(happens(handle(), 'click', 1428)).toBe(false);
	expect(asked).toEqual([raised]);
	happens(handle(), 'click', 1500);
	expect(asked).toHaveLength(2);
});

it.each(['pointerup', 'pointercancel'] as const)(
	'a drag that ended in no click (%s) takes none from the keyboard after it',
	(end) => {
		drawn(end, 490);
		expect(asked).toEqual(['peek']);
		happens(handle(), 'click', 2500);
		expect(asked).toEqual(['peek', 'half']);
	}
);

it('a tap on a row right after the sheet was drawn up goes to the row', () => {
	drawn('pointerup', 300);
	detent = 'full';
	flushSync();
	const row = document.querySelector('.row')!;
	happens(row, 'pointerdown', 1500, finger(400));
	expect(happens(row, 'click', 1560)).toBe(true);
});
