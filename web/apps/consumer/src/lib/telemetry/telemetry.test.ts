import type { TelemetryBatch } from '@mybicocca/relay/protocol';
import { describe, expect, it, vi } from 'vitest';
import { DataFailure } from '#lib/data/errors.ts';
import { FLUSH_DELAY_MS, MAX_ENTRIES, Telemetry } from './telemetry.ts';

/** A {@link Telemetry} on a clock, a switch and a scheduler the test drives, and what it sent. */
function harness(options: { enabled?: boolean; screen?: string } = {}) {
	let time = 0;
	let enabled = options.enabled ?? true;
	const batches: TelemetryBatch[] = [];
	const scheduled: { run: () => void; ms: number }[] = [];
	const telemetry = new Telemetry({
		enabled: () => enabled,
		id: () => 'ABCDE12345',
		app: '1.2.3',
		send: (batch) => void batches.push(batch),
		screen: () => options.screen,
		now: () => time,
		schedule: (run, ms) => void scheduled.push({ run, ms })
	});
	return {
		telemetry,
		batches,
		scheduled,
		advance: (ms: number) => void (time += ms),
		turn: (on: boolean) => void (enabled = on),
		/** Everything sent, after a flush. */
		entries: () => {
			telemetry.flush();
			return batches.flatMap((batch) => batch.entries);
		}
	};
}

describe('Telemetry', () => {
	it('queues and sends nothing while usage data is off', async () => {
		const { telemetry, batches, scheduled, turn } = harness({ enabled: false, screen: 'home' });
		telemetry.start('exam_book').stop('ok');
		await telemetry.trace('sign_in', async () => 'done');
		telemetry.screen('home');
		telemetry.vital('lcp', 1234);
		telemetry.handled({ kind: 'offline' });
		telemetry.event('uncaught_error', { error_name: 'TypeError' }, 'app.js:1:2');
		// Turned on afterwards, a flush finds nothing left over from while it was off.
		turn(true);
		telemetry.flush();
		expect(batches).toEqual([]);
		expect(scheduled).toEqual([]);
	});

	it('schedules one flush for the first entry and sends an envelope when it runs', () => {
		const { telemetry, batches, scheduled } = harness();
		telemetry.screen('home');
		telemetry.screen('exams');
		expect(scheduled).toHaveLength(1);
		expect(scheduled[0]?.ms).toBe(FLUSH_DELAY_MS);
		expect(batches).toEqual([]);
		scheduled[0]?.run();
		expect(batches).toEqual([
			{
				v: 1,
				id: 'ABCDE12345',
				platform: 'web',
				app: '1.2.3',
				entries: [
					{ type: 'event', name: 'screen_view', attributes: { screen: 'home' } },
					{ type: 'event', name: 'screen_view', attributes: { screen: 'exams' } }
				]
			}
		]);
	});

	it('schedules again once a flush went out', () => {
		const { telemetry, scheduled } = harness();
		telemetry.screen('home');
		scheduled[0]?.run();
		telemetry.screen('exams');
		expect(scheduled).toHaveLength(2);
	});

	it('sends a full batch at once, and never more than the most a batch carries', () => {
		const { telemetry, batches, scheduled } = harness();
		for (let index = 0; index < MAX_ENTRIES + 3; index++) telemetry.screen('home');
		expect(batches).toHaveLength(1);
		expect(batches[0]?.entries).toHaveLength(MAX_ENTRIES);
		// The rest wait for a scheduled flush.
		scheduled.at(-1)?.run();
		expect(batches.map((batch) => batch.entries.length)).toEqual([MAX_ENTRIES, 3]);
	});

	it('drops what was waiting if usage data was turned off before the flush', () => {
		const { telemetry, batches, turn } = harness();
		telemetry.screen('home');
		turn(false);
		telemetry.flush();
		turn(true);
		telemetry.flush();
		expect(batches).toEqual([]);
	});

	it('keeps going when sending throws', () => {
		const telemetry = new Telemetry({
			enabled: () => true,
			id: () => 'ABCDE12345',
			app: '1.2.3',
			send: () => {
				throw new Error('beacon refused');
			},
			screen: () => undefined,
			now: () => 0
		});
		telemetry.screen('home');
		expect(() => telemetry.flush()).not.toThrow();
	});

	describe('clear', () => {
		it('drops the queue and the open journeys', () => {
			const { telemetry, entries } = harness();
			telemetry.screen('home');
			telemetry.begin('app_start');
			telemetry.clear();
			expect(telemetry.isOpen('app_start')).toBe(false);
			telemetry.finish('app_start', 'ok');
			expect(entries()).toEqual([]);
		});
	});

	describe('start', () => {
		it('measures on the injected clock, rounded', () => {
			const { telemetry, advance, entries } = harness();
			const span = telemetry.start('exam_book');
			advance(412.6);
			span.stop('ok');
			expect(entries()).toEqual([
				{ type: 'journey', name: 'exam_book', ms: 413, attributes: { outcome: 'ok' } }
			]);
		});

		it('counts from `startedAt` when given', () => {
			const { telemetry, advance, entries } = harness();
			advance(1_000);
			telemetry.start('app_start', {}, 250).stop('ok', { source: 'cache' });
			expect(entries()).toEqual([
				{
					type: 'journey',
					name: 'app_start',
					ms: 750,
					attributes: { source: 'cache', outcome: 'ok' }
				}
			]);
		});

		it('keeps the first outcome when stopped twice', () => {
			const { telemetry, advance, entries } = harness();
			const span = telemetry.start('library_book');
			advance(100);
			span.stop('rejected');
			advance(100);
			span.stop('ok');
			span.fail(new Error('late'));
			expect(entries()).toEqual([
				{ type: 'journey', name: 'library_book', ms: 100, attributes: { outcome: 'rejected' } }
			]);
		});

		it('leaves out attributes left undefined', () => {
			const { telemetry, entries } = harness();
			telemetry
				.start('screen_content', { screen: 'exams', source: undefined })
				.stop('ok', { service: undefined });
			expect(entries()[0]?.attributes).toEqual({ screen: 'exams', outcome: 'ok' });
		});

		it("fails with the error's outcome", () => {
			const { telemetry, entries } = harness();
			telemetry.start('exam_cancel').fail(new DataFailure({ kind: 'timeout' }));
			expect(entries()[0]?.attributes).toEqual({ outcome: 'timeout' });
		});
	});

	describe('trace', () => {
		it('ends ok and returns the value when the work resolves', async () => {
			const { telemetry, advance, entries } = harness();
			const value = await telemetry.trace('quiz_submit', async () => {
				advance(30);
				return 42;
			});
			expect(value).toBe(42);
			expect(entries()).toEqual([
				{ type: 'journey', name: 'quiz_submit', ms: 30, attributes: { outcome: 'ok' } }
			]);
		});

		it("ends with the error's outcome and rethrows it", async () => {
			const { telemetry, entries } = harness();
			const failure = new DataFailure({ kind: 'unavailable', service: 'esse3', status: 503 });
			await expect(
				telemetry.trace('exam_book', () => Promise.reject(failure), { career_pick: 'no' })
			).rejects.toBe(failure);
			expect(entries()[0]?.attributes).toEqual({ career_pick: 'no', outcome: 'unavailable' });
		});

		it('ends cancelled when the work is aborted', async () => {
			const { telemetry, entries } = harness();
			await expect(
				telemetry.trace('forum_post', () =>
					Promise.reject(new DOMException('The user aborted a request.', 'AbortError'))
				)
			).rejects.toThrow();
			expect(entries()[0]?.attributes).toEqual({ outcome: 'cancelled' });
		});
	});

	describe('begin and finish', () => {
		it('times a journey opened in one place and ended in another', () => {
			const { telemetry, advance, entries } = harness();
			telemetry.begin('first_content');
			expect(telemetry.isOpen('first_content')).toBe(true);
			advance(800);
			telemetry.finish('first_content', 'ok');
			expect(telemetry.isOpen('first_content')).toBe(false);
			expect(entries()).toEqual([
				{ type: 'journey', name: 'first_content', ms: 800, attributes: { outcome: 'ok' } }
			]);
		});

		it('keeps the first start when begun twice', () => {
			const { telemetry, advance, entries } = harness();
			telemetry.begin('app_start');
			advance(500);
			telemetry.begin('app_start');
			advance(500);
			telemetry.finish('app_start', 'ok', { source: 'network' });
			expect(entries()).toEqual([
				{
					type: 'journey',
					name: 'app_start',
					ms: 1_000,
					attributes: { source: 'network', outcome: 'ok' }
				}
			]);
		});

		it('ignores finishing a journey that is not open', () => {
			const { telemetry, entries } = harness();
			telemetry.finish('sign_in', 'ok');
			telemetry.begin('sign_in');
			telemetry.finish('sign_in', 'ok');
			telemetry.finish('sign_in', 'auth');
			expect(entries()).toHaveLength(1);
		});
	});

	describe('handled', () => {
		it("reports the error's kind and service on the current screen", () => {
			const { telemetry, entries } = harness({ screen: 'exams' });
			telemetry.handled({ kind: 'rejected', service: 'moodleWeb', status: 422, message: 'No' });
			telemetry.handled({ kind: 'offline' }, 'calendar');
			expect(entries()).toEqual([
				{
					type: 'event',
					name: 'handled_error',
					attributes: { outcome: 'rejected', service: 'moodle_web', screen: 'exams' }
				},
				{
					type: 'event',
					name: 'handled_error',
					attributes: { outcome: 'offline', service: 'none', screen: 'calendar' }
				}
			]);
		});

		it('leaves the screen out when there is none', () => {
			const { telemetry, entries } = harness();
			telemetry.handled({ kind: 'network' });
			expect(entries()[0]?.attributes).toEqual({ outcome: 'network', service: 'none' });
		});
	});

	describe('event', () => {
		it('carries a stack only when given one', () => {
			const { telemetry, entries } = harness();
			telemetry.event('uncaught_error', { error_name: 'TypeError' }, 'app.js:1:2');
			telemetry.event('uncaught_error', { error_name: 'RangeError' });
			expect(entries()).toEqual([
				{
					type: 'event',
					name: 'uncaught_error',
					attributes: { error_name: 'TypeError' },
					stack: 'app.js:1:2'
				},
				{ type: 'event', name: 'uncaught_error', attributes: { error_name: 'RangeError' } }
			]);
		});
	});

	describe('vital', () => {
		it('rounds milliseconds to integers and CLS to three decimals, on the current screen', () => {
			const { telemetry, entries } = harness({ screen: 'home' });
			telemetry.vital('lcp', 1234.56);
			telemetry.vital('cls', 0.123_456);
			expect(entries()).toEqual([
				{ type: 'vital', name: 'lcp', value: 1235, attributes: { screen: 'home' } },
				{ type: 'vital', name: 'cls', value: 0.123, attributes: { screen: 'home' } }
			]);
		});

		it('has no attributes without a screen', () => {
			const { telemetry, entries } = harness();
			telemetry.vital('ttfb', 87.4);
			expect(entries()).toEqual([{ type: 'vital', name: 'ttfb', value: 87, attributes: {} }]);
		});
	});

	it('reads the switch on every entry', () => {
		const { telemetry, turn, entries } = harness({ enabled: false });
		telemetry.screen('home');
		turn(true);
		telemetry.screen('exams');
		expect(entries()).toEqual([
			{ type: 'event', name: 'screen_view', attributes: { screen: 'exams' } }
		]);
	});

	it('works without a scheduler, waiting for an explicit flush', () => {
		const send = vi.fn();
		const telemetry = new Telemetry({
			enabled: () => true,
			id: () => 'ABCDE12345',
			app: '1.2.3',
			send,
			screen: () => undefined,
			now: () => 0
		});
		telemetry.screen('home');
		expect(send).not.toHaveBeenCalled();
		telemetry.flush();
		expect(send).toHaveBeenCalledOnce();
	});
});
