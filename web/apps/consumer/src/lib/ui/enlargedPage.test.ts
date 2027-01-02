import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { CardMotion } from '../features/profile/cardMotion.ts';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

/*
 * A page enlarged with two fingers moves under one. The browser moves it only where the styles let it,
 * and a swipe of the app's that took the finger all the same would change the month under it: both ask
 * the same mark on the root (`pinched`).
 */
it.each([
	['../features/calendar/components/MonthGrid.svelte', 'swipeMonth'],
	['../features/calendar/components/Timeline.svelte', 'gestures'],
	['../features/course/components/CourseLayout.svelte', 'swipeTabs'],
	['./Overlay.svelte', 'pointerdown'],
	['./ToastHost.svelte', 'swipeStart'],
	['./PullToRefresh.svelte', 'atTop', 'movesDown']
])('in %s, %s asks before it takes a finger', (file, gesture, asked = 'pinched') => {
	const from = read(file).split(`function ${gesture}(`)[1];
	expect(from.slice(0, from.search(/\n\t\}/))).toMatch(new RegExp(`\\b${asked}\\(\\)`));
});

it('where the app has a swipe or a grip, an enlarged page is the browser’s to move', () => {
	const base = read('../../../../../packages/styles/src/base.css');
	const values = (selector: string) => {
		const [rule] = base
			.split(`\t${selector} {`)
			.filter((rest) => rest.split('}')[0].includes('--touch-'));
		const said = rule.split('}')[0].matchAll(/(--touch-\w+): ([\w-]+);/g);
		return Object.fromEntries([...said].map(([, name, value]) => [name, value]));
	};
	expect(values('html')).toEqual({
		'--touch-swipe': 'pan-y',
		'--touch-grip': 'none',
		'--touch-still': 'pinch-zoom'
	});
	expect(values('html[data-pinched]')).toEqual({
		'--touch-swipe': 'manipulation',
		'--touch-grip': 'manipulation',
		'--touch-still': 'manipulation'
	});
	expect(read('../features/course/components/CourseLayout.svelte')).toMatch(
		/:global\(html\[data-pinched\]\) \.course \{\s*touch-action: manipulation;/
	);
});

it.each([
	'../features/calendar/components/MonthGrid.svelte',
	'../features/calendar/components/Timeline.svelte',
	'../features/calendar/components/EventCard.svelte',
	'../features/calendar/components/AgendaSheet.svelte',
	'../features/library/components/CrowdingWeek.svelte',
	'../features/profile/components/StudentCard.svelte',
	'./Overlay.svelte',
	'./ToastHost.svelte'
])('nothing in %s holds the finger for good', (file) => {
	expect(read(file)).not.toMatch(/touch-action: (pan-y|none);/);
});

it.each([
	[
		'./Dialog.svelte',
		/\.dialog:not\(:global\(\[data-tiny\]\)\),\s+\.dialog:not\(:global\(\[data-tiny\]\)\) \.still \{\s+touch-action: var\(--touch-still\);/
	],
	[
		'../shell/CommandPalette.svelte',
		/\.palette:not\(:global\(\[data-tiny\]\)\),\s+\.palette:not\(:global\(\[data-tiny\]\)\) \.results\.still \{\s+touch-action: var\(--touch-still\);/
	],
	[
		'./Overlay.svelte',
		/\.overlay:not\(\[data-short\]\) \.still \{\s+touch-action: var\(--touch-still\);/
	]
])('in %s, what has nothing to scroll is still', (file, rule) => {
	expect(read(file)).toMatch(rule);
});

afterEach(() => vi.unstubAllGlobals());

/** The student card, with the page around it enlarged or not. */
function card(enlarged: boolean) {
	vi.stubGlobal('document', { documentElement: { hasAttribute: () => enlarged } });
	vi.stubGlobal('window', { visualViewport: null });
	vi.stubGlobal('requestAnimationFrame', () => 1);
	vi.stubGlobal('cancelAnimationFrame', () => {});
	const setPointerCapture = vi.fn();
	const stage = {
		setPointerCapture,
		style: { setProperty() {} },
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 180 })
	};
	const motion = new CardMotion({
		stage,
		card: stage,
		surface: stage,
		onface() {},
		still: () => true
	} as never);
	const finger = (type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number) =>
		motion[type]({
			pointerId: 1,
			pointerType: 'touch',
			clientX,
			clientY: 90,
			timeStamp: clientX
		} as PointerEvent);
	return { setPointerCapture, finger };
}

it('the student card turns under a finger, but not over an enlarged page', () => {
	for (const enlarged of [false, true]) {
		const { setPointerCapture, finger } = card(enlarged);
		finger('pointerdown', 100);
		finger('pointermove', 160);
		expect(setPointerCapture).toHaveBeenCalledTimes(enlarged ? 0 : 1);
	}
});
