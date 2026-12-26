import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startAtTop, stepScreen, type StepScreen } from './startAtTop.svelte.ts';

/** Something that scrolls, as far as the test needs it. */
class Scroller {
	top = 0;
	scrollTo({ top, behavior }: ScrollToOptions) {
		expect(behavior).toBe('instant');
		this.top = top ?? this.top;
	}
}

describe('startAtTop', () => {
	let screen = $state<StepScreen>({ step: 'courses', year: 2 });
	let page: Scroller;
	let list: Scroller;
	let close: () => void;

	/** Where the page and the list stand, both left at 884, once `next` is on screen. */
	function placesAt(next: StepScreen): number[] {
		page.top = 884;
		list.top = 884;
		screen = next;
		flushSync();
		return [page.top, list.top];
	}

	beforeEach(() => {
		page = new Scroller();
		list = new Scroller();
		vi.stubGlobal('window', page);
		screen = { step: 'courses', year: 2 };
		close = $effect.root(() =>
			startAtTop(
				() => screen,
				() => [list as unknown as Element]
			)
		);
	});
	afterEach(() => {
		close();
		vi.unstubAllGlobals();
	});

	it('leaves the screen it opens on where the browser put it', () => {
		page.top = 120;
		flushSync();
		expect(page.top).toBe(120);
	});

	it('starts the next year, the next step and the one gone back to at the top', () => {
		flushSync();
		expect(placesAt({ step: 'courses', year: 3 })).toEqual([0, 0]);
		expect(placesAt({ step: 'elearning' })).toEqual([0, 0]);
		expect(placesAt({ step: 'courses', year: 3 })).toEqual([0, 0]);
	});

	it('starts the next stage of a step at the top', () => {
		flushSync();
		placesAt({ step: 'theme', stage: 'palette' });
		expect(placesAt({ step: 'theme', stage: 'brightness' })).toEqual([0, 0]);
	});

	it('starts a career whose courses are still to come at the top', () => {
		flushSync();
		expect(placesAt({ step: 'courses' })).toEqual([0, 0]);
	});

	it('leaves a screen where it is while it stays, or its years come in', () => {
		flushSync();
		expect(placesAt({ step: 'courses', year: 2 })).toEqual([884, 884]);
		placesAt({ step: 'elearning_courses' });
		expect(placesAt({ step: 'elearning_courses', year: 1 })).toEqual([884, 884]);
	});
});

describe('stepScreen', () => {
	it('counts a stage or a year only on the step it belongs to', () => {
		const flow = {
			themeStage: 'palette',
			protectionStage: 'ask_lock',
			shownCourseYear: () => 2,
			shownElearningYear: () => 1
		} as const;
		expect(stepScreen({ ...flow, step: 'career' })).toEqual({ step: 'career' });
		expect(stepScreen({ ...flow, step: 'theme' })).toEqual({ step: 'theme', stage: 'palette' });
		expect(stepScreen({ ...flow, step: 'protection' }).stage).toBe('ask_lock');
		expect(stepScreen({ ...flow, step: 'courses' }).year).toBe(2);
		expect(stepScreen({ ...flow, step: 'elearning_courses' }).year).toBe(1);
	});
});
