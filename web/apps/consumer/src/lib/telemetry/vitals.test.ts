import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Vital } from './catalog.ts';
import {
	browserTarget,
	Interactions,
	LayoutShifts,
	startVitals,
	type VitalsTarget
} from './vitals.ts';

describe('LayoutShifts', () => {
	it('scores the largest session window, ignoring shifts after input', () => {
		const shifts = new LayoutShifts();
		shifts.add({ value: 0.1, startTime: 0, hadRecentInput: false });
		shifts.add({ value: 0.1, startTime: 500, hadRecentInput: false });
		shifts.add({ value: 0.5, startTime: 800, hadRecentInput: true });
		// More than a second later: a new window.
		shifts.add({ value: 0.05, startTime: 2_000, hadRecentInput: false });
		expect(shifts.value).toBeCloseTo(0.2);
	});

	it('closes a window after five seconds however close its shifts', () => {
		const shifts = new LayoutShifts();
		for (let time = 0; time <= 6_000; time += 500)
			shifts.add({ value: 0.01, startTime: time, hadRecentInput: false });
		expect(shifts.value).toBeCloseTo(0.1);
	});

	it('is 0 without shifts', () => {
		expect(new LayoutShifts().value).toBe(0);
	});
});

describe('Interactions', () => {
	it("takes each interaction's longest event and the worst interaction", () => {
		const interactions = new Interactions();
		interactions.add({ interactionId: 1, duration: 80 });
		interactions.add({ interactionId: 1, duration: 120 });
		interactions.add({ interactionId: 2, duration: 90 });
		interactions.add({ duration: 500 });
		interactions.add({ interactionId: 0, duration: 600 });
		expect(interactions.value).toBe(120);
	});

	it('skips one outlier per fifty interactions', () => {
		const interactions = new Interactions();
		for (let id = 1; id <= 100; id++) interactions.add({ interactionId: id, duration: id });
		expect(interactions.value).toBe(98);
	});

	it('has no value before any interaction', () => {
		expect(new Interactions().value).toBeUndefined();
	});
});

/** A page whose entries and visibility the test drives. */
function fakePage(supported = ['paint', 'navigation', 'largest-contentful-paint', 'layout-shift']) {
	const callbacks = new Map<string, (entries: PerformanceEntry[]) => void>();
	let hidden: (() => void) | undefined;
	let input: (() => void) | undefined;
	const stopped: string[] = [];
	const target: VitalsTarget = {
		observe(type, callback) {
			if (!supported.includes(type)) return undefined;
			callbacks.set(type, callback);
			return () => void stopped.push(type);
		},
		onHidden: (run) => void (hidden = run),
		onInput: (run) => void (input = run)
	};
	const emit = (type: string, ...entries: object[]) =>
		callbacks.get(type)?.(entries as PerformanceEntry[]);
	return { target, emit, hide: () => hidden?.(), input: () => input?.(), stopped };
}

describe('startVitals', () => {
	it('reports the first paint and the response at once, the rest when hidden, each once', () => {
		const page = fakePage();
		const reported: Array<[Vital, number]> = [];
		startVitals((name, value) => reported.push([name, value]), page.target);
		page.emit(
			'paint',
			{ name: 'first-paint', startTime: 90 },
			{ name: 'first-contentful-paint', startTime: 120 }
		);
		page.emit('navigation', { responseStart: 45 });
		page.emit('largest-contentful-paint', { startTime: 300 }, { startTime: 900 });
		page.emit('layout-shift', { value: 0.02, startTime: 100, hadRecentInput: false });
		expect(reported).toEqual([
			['fcp', 120],
			['ttfb', 45]
		]);
		page.hide();
		page.hide();
		expect(reported).toEqual([
			['fcp', 120],
			['ttfb', 45],
			['lcp', 900],
			['cls', 0.02]
		]);
		expect(page.stopped).toEqual(['largest-contentful-paint', 'layout-shift']);
	});

	it('stops following the largest paint at the first input', () => {
		const page = fakePage();
		const reported: Array<[Vital, number]> = [];
		startVitals((name, value) => reported.push([name, value]), page.target);
		page.input();
		expect(page.stopped).toEqual(['largest-contentful-paint']);
	});

	it('reports nothing the browser cannot measure', () => {
		const page = fakePage([]);
		const reported: Array<[Vital, number]> = [];
		startVitals((name, value) => reported.push([name, value]), page.target);
		page.hide();
		expect(reported).toEqual([]);
	});

	it('does nothing without a target', () => {
		const reported: Vital[] = [];
		startVitals((name) => reported.push(name), undefined);
		expect(reported).toEqual([]);
	});
});

describe('browserTarget', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	/** A `PerformanceObserver` that supports `supported` and records what it was asked to observe. */
	function stubObserver(supported: string[] | undefined) {
		const observed: PerformanceObserverInit[] = [];
		vi.stubGlobal(
			'PerformanceObserver',
			class {
				static supportedEntryTypes = supported;
				observe(init: PerformanceObserverInit) {
					observed.push(init);
				}
				disconnect() {}
			}
		);
		vi.stubGlobal('document', {});
		return observed;
	}

	it('is missing in a browser without PerformanceObserver', () => {
		vi.stubGlobal('document', {});
		vi.stubGlobal('PerformanceObserver', undefined);
		expect(browserTarget()).toBeUndefined();
	});

	it('observes only the entry types the browser supports, buffered', () => {
		const observed = stubObserver(['paint', 'event']);
		const target = browserTarget();
		expect(target?.observe('layout-shift', () => {})).toBeUndefined();
		expect(target?.observe('paint', () => {})).toBeTypeOf('function');
		target?.observe('event', () => {}, { durationThreshold: 40 });
		expect(observed).toEqual([
			{ type: 'paint', buffered: true },
			{ type: 'event', buffered: true, durationThreshold: 40 }
		]);
	});

	it('observes nothing where the browser lists no supported types', () => {
		const observed = stubObserver(undefined);
		expect(browserTarget()?.observe('paint', () => {})).toBeUndefined();
		expect(observed).toEqual([]);
	});
});
