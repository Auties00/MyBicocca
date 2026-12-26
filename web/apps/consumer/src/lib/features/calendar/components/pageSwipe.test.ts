import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, type IsoDate } from '#lib/format/days.ts';
import { pageSwipe } from './pageSwipe.ts';
import WeekStrip from './WeekStrip.svelte';

const WIDTH = 300;
const TUESDAY = '2026-10-27' as IsoDate;

/** The pages' frame, as far as a swipe asks of it, around what glides. */
class Frame extends EventTarget {
	setPointerCapture = vi.fn();
	firstElementChild = Object.assign(new EventTarget(), {
		getAnimations: () => (running ? [{}] : [])
	});
}

let frame: Frame;
/** Whether two fingers have enlarged the page. */
let enlarged: boolean;
let date: IsoDate;
let drag: { from: IsoDate; by: number };
/** The strip as the new day comes, before the pages are put back: a frame may show it. */
let arriving: ReturnType<typeof strip>;
let at: number;
let gliding: boolean;
/** Where the screen last showed the pages: a transition runs only from there to another place. */
let shown: number;
let running: boolean;
let swipe: ReturnType<typeof pageSwipe>;

const show = (day: IsoDate) => {
	date = day;
	running = false;
	arriving = strip();
	swipe.arrived();
	shown = at;
};

beforeEach(() => {
	enlarged = false;
	vi.stubGlobal('document', { documentElement: { hasAttribute: () => enlarged } });
	vi.stubGlobal('window', { visualViewport: null });
	frame = new Frame();
	[date, drag, at, gliding, shown, running] = [
		TUESDAY,
		{ from: TUESDAY, by: 0 },
		0,
		false,
		0,
		false
	];
	swipe = pageSwipe({
		swipes: () => true,
		width: () => WIDTH,
		draw: (x, settling) => {
			running = settling && x !== shown;
			[at, gliding] = [x, settling];
		},
		drag: (by) => (drag = { from: date, by }),
		page: (delta) => show(addDays(date, delta))
	});
	swipe.attach(frame as unknown as HTMLElement);
});

let clock = 0;
const finger = (type: string, x: number, y = 0, pointerType = 'touch') => {
	const event = new Event(type);
	Object.defineProperty(event, 'timeStamp', { value: (clock += 100) });
	frame.dispatchEvent(
		Object.assign(event, { clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType })
	);
};
/** A finger through these places, lifted at the last; the screen shows each but the last `unseen`. */
const draw = async (places: number[], unseen = 0, end = 'pointerup') => {
	finger('pointerdown', places[0]);
	places.slice(1).forEach((x, index) => {
		finger('pointermove', x);
		if (index < places.length - 1 - unseen) shown = at;
	});
	finger(end, places.at(-1)!);
	await tick();
};
/** The browser tells that a transition ended only where one ran. */
const glide = () => {
	if (!running) return;
	[running, shown] = [false, at];
	frame.firstElementChild.dispatchEvent(new Event('transitionend'));
};

/** The strip's days: which is chosen, which wears the white text, and where the pill stands. */
function strip() {
	const html = render(WeekStrip, {
		props: { date, today: TUESDAY, byDay: new Map(), drag, onpick() {} }
	}).body;
	const buttons = [...html.matchAll(/<button[^>]*class="([^"]*)"[^>]*aria-pressed="(\w+)"/g)];
	return {
		chosen: buttons.findIndex(([, , pressed]) => pressed === 'true'),
		white: buttons.findIndex(([, names]) => names.split(' ').includes('selected')),
		pill: Number(/--pos: ?([-\d.]+)/.exec(html)![1]),
		glides: /--dragging: ?0/.test(html)
	};
}
const all = (index: number) => ({ chosen: index, white: index, pill: index, glides: true });

describe('after a swipe the strip marks the day that is shown', () => {
	it.each([
		['to the next day', [280, 200, 60], '2026-10-28', 2],
		['to the day before', [60, 200, 280], '2026-10-26', 0]
	])('%s', async (_, places, day, index) => {
		await draw(places);
		glide();
		expect([date, drag.by, at, gliding]).toEqual([day, 0, 0, false]);
		expect(arriving).toEqual(all(index));
		expect(strip()).toEqual(all(index));
	});

	it('several in a row, there and back', async () => {
		for (const index of [2, 3, 4]) {
			await draw([280, 200, 60]);
			glide();
			expect(strip()).toEqual(all(index));
		}
		await draw([60, 200, 280]);
		glide();
		expect(strip()).toEqual(all(3));
	});

	it.each([
		['takes no second day', [280, 200, 60]],
		['does not call the first one off', [280, 250, 240]]
	])('a finger that comes while the pages still glide %s', async (_, places) => {
		await draw([280, 200, 60]);
		await draw(places);
		glide();
		expect(date).toBe('2026-10-28');
		expect(strip()).toEqual(all(2));
	});

	it('over the end of the week, and back', async () => {
		show('2026-11-01' as IsoDate);
		await draw([280, 200, 60]);
		glide();
		expect(date).toBe('2026-11-02');
		expect(arriving).toEqual(all(0));
		expect(strip()).toEqual(all(0));
		await draw([60, 200, 280]);
		glide();
		expect(arriving).toEqual(all(6));
		expect(strip()).toEqual(all(6));
	});

	it('given up halfway, or taken by the browser', async () => {
		await draw([280, 250, 240]);
		glide();
		expect([date, drag.by]).toEqual([TUESDAY, 0]);
		expect(strip()).toEqual(all(1));
		await draw([280, 200, 60], 0, 'pointercancel');
		glide();
		expect([date, at, gliding]).toEqual([TUESDAY, 0, false]);
		expect(strip()).toEqual(all(1));
	});

	it('a day tapped while the pages glide is the one marked', async () => {
		await draw([280, 200, 60]);
		show('2026-10-30' as IsoDate);
		glide();
		expect(date).toBe('2026-10-30');
		expect(arriving).toEqual(all(4));
		expect(strip()).toEqual(all(4));
	});
});

describe('the next finger is taken where nothing was left to glide', () => {
	it.each([
		['lifted where it began', [280, 200, 280], 0],
		['lifted after one short step, before the pages moved', [280, 266], 0],
		['lifted before the screen showed its short step', [280, 266, 262], 1]
	])('%s', async (_, places, unseen) => {
		await draw(places, unseen);
		expect([at, gliding, date]).toEqual([0, false, TUESDAY]);
		await draw([280, 200, 60]);
		glide();
		expect(date).toBe('2026-10-28');
	});

	it('lifted a whole page away: that day comes at once', async () => {
		await draw([300, 200, 0]);
		expect(date).toBe('2026-10-28');
		expect(strip()).toEqual(all(2));
	});
});

it('under the finger the white text goes with the pill', () => {
	finger('pointerdown', 280);
	finger('pointermove', 260);
	finger('pointermove', 280 - WIDTH * 0.4);
	expect(strip()).toEqual({ chosen: 1, white: 1, pill: 1.4, glides: false });
	finger('pointermove', 280 - WIDTH * 0.6);
	expect(strip()).toEqual({ chosen: 1, white: 2, pill: 1.6, glides: false });
});

it('a finger down the page, a mouse: no swipe', () => {
	finger('pointerdown', 280);
	finger('pointermove', 270, 40);
	finger('pointermove', 60, 60);
	finger('pointerup', 60, 60);
	finger('pointerdown', 280, 0, 'mouse');
	finger('pointermove', 200, 0, 'mouse');
	finger('pointermove', 60, 0, 'mouse');
	finger('pointerup', 60, 0, 'mouse');
	expect([date, drag.by, at]).toEqual([TUESDAY, 0, 0]);
});

it('leaves the finger to a page enlarged with two, and swipes again once it no longer is', async () => {
	enlarged = true;
	await draw([280, 200, 60]);
	glide();
	expect([date, drag.by, at]).toEqual([TUESDAY, 0, 0]);
	expect(frame.setPointerCapture).not.toHaveBeenCalled();
	enlarged = false;
	await draw([280, 200, 60]);
	glide();
	expect(date).toBe('2026-10-28');
});

it('the timeline puts its pages and the strip back whenever its days change', () => {
	const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
	const timeline = read('./Timeline.svelte');
	expect(timeline).toMatch(
		/\$effect\.pre\(\(\) => \{\s*void days\[0\];\s*untrack\(paging\.arrived\);\s*\}\);/
	);
	expect(timeline).toContain('drag: (fraction) => ondrag?.(fraction)');
	expect(timeline).toContain('{@attach paging.attach}');
	expect(read('./CompactCalendar.svelte')).toContain(
		'ondrag={(by) => (drag = { from: date, by })}'
	);
	// Of another week it is another element: one that glided there would cross the days between.
	expect(read('./WeekStrip.svelte')).toMatch(/\{#key days\[0\]\}\s*<span class="pill"/);
});
