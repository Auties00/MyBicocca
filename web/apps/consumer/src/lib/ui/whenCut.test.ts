import { afterEach, describe, expect, it, vi } from 'vitest';
import { whenCut } from './whenCut.ts';

// Node lays nothing out: the sizes are the test's, and it runs the observers by hand.
const looks: Array<() => void> = [];
let observed = 0;
class Observer {
	constructor(run: () => void) {
		looks.push(run);
	}
	observe() {
		observed++;
	}
	disconnect() {
		observed--;
	}
}

let fonts = new EventTarget();

function title(size: { scrollHeight: number; clientHeight: number; scrollWidth?: number }) {
	vi.stubGlobal('ResizeObserver', Observer);
	vi.stubGlobal('MutationObserver', Observer);
	vi.stubGlobal('document', { fonts });
	const told: boolean[] = [];
	const text = { scrollWidth: 200, clientWidth: 200, ...size };
	const stop = whenCut((cut) => told.push(cut))(text as unknown as HTMLElement);
	return { told, text, stop: stop as () => void, change: () => looks.forEach((look) => look()) };
}

describe('whenCut', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		looks.length = observed = 0;
		fonts = new EventTarget();
	});

	it('says at once whether lines are missing, or the end of the only one', () => {
		expect(title({ scrollHeight: 46, clientHeight: 46 }).told).toEqual([false]);
		expect(title({ scrollHeight: 69, clientHeight: 46 }).told).toEqual([true]);
		expect(title({ scrollHeight: 16, clientHeight: 16, scrollWidth: 260 }).told).toEqual([true]);
	});

	it('says it again only when it changes, and stops with the text', () => {
		const { told, text, stop, change } = title({ scrollHeight: 69, clientHeight: 46 });
		change();
		expect(told).toEqual([true]);
		// Turned on its side, there is room for all of it.
		text.scrollHeight = 46;
		change();
		expect(told).toEqual([true, false]);
		expect(observed).toBe(2);
		stop();
		expect(observed).toBe(0);
	});

	it('looks again once a late font is there, and no more when the text has gone', () => {
		const { told, text, stop } = title({ scrollHeight: 46, clientHeight: 46 });
		text.scrollHeight = 69;
		fonts.dispatchEvent(new Event('loadingdone'));
		expect(told).toEqual([false, true]);
		stop();
		text.scrollHeight = 46;
		fonts.dispatchEvent(new Event('loadingdone'));
		expect(told).toEqual([false, true]);
	});
});
