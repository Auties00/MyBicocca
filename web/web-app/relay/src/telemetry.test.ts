import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsEngineDataset } from './env.ts';
import { RelayHeader, TELEMETRY_PATH } from './protocol.ts';
import { createTelemetry } from './telemetry.ts';

const ID = '0123456789';

function fakeSink() {
	const writeDataPoint = vi.fn<AnalyticsEngineDataset['writeDataPoint']>();
	return { sink: { writeDataPoint }, writeDataPoint };
}

function post(body: unknown, init: RequestInit = {}): Request {
	return new Request(`http://localhost:5173${TELEMETRY_PATH}`, {
		method: 'POST',
		headers: { 'content-type': 'text/plain' },
		body: typeof body === 'string' ? body : JSON.stringify(body),
		...init
	});
}

function batch(entries: unknown[], overrides: Record<string, unknown> = {}) {
	return { v: 1, id: ID, platform: 'web', app: '1.4.0', entries, ...overrides };
}

describe('telemetry', () => {
	it('writes one data point per entry in the documented layout', async () => {
		const { sink, writeDataPoint } = fakeSink();
		const response = await createTelemetry()(
			post(
				batch([
					{
						type: 'journey',
						name: 'screen_content',
						ms: 812.5,
						attributes: { screen: 'calendar', source: 'cache', outcome: 'ok' }
					},
					{
						type: 'event',
						name: 'handled_error',
						attributes: { outcome: 'timeout', service: 'esse3' }
					},
					{
						type: 'event',
						name: 'uncaught_error',
						attributes: { error_name: 'TypeError', screen: 'exams' },
						stack: '/_app/immutable/entry/app.js:1:2\n/_app/immutable/chunks/chunk.js:3:4'
					},
					{ type: 'vital', name: 'cls', value: 0.12, attributes: { screen: 'home' } },
					{
						type: 'journey',
						name: 'sign_in',
						ms: 0,
						attributes: { outcome: 'ok', career_pick: 'no' }
					},
					{
						type: 'journey',
						name: 'data_load',
						ms: 40,
						attributes: { feature: 'esse3.transcript.getBookingsByMatId' }
					}
				])
			),
			sink
		);

		expect(response.status).toBe(204);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.text()).toBe('');
		expect(writeDataPoint.mock.calls.map(([point]) => point)).toEqual([
			{
				indexes: [ID],
				blobs: [
					'journey',
					'screen_content',
					'web',
					'1.4.0',
					'ok',
					'cache',
					'',
					'',
					'calendar',
					'',
					'',
					''
				],
				doubles: [812.5, 1]
			},
			{
				indexes: [ID],
				blobs: [
					'event',
					'handled_error',
					'web',
					'1.4.0',
					'timeout',
					'',
					'esse3',
					'',
					'',
					'',
					'',
					''
				],
				doubles: [0, 1]
			},
			{
				indexes: [ID],
				blobs: [
					'event',
					'uncaught_error',
					'web',
					'1.4.0',
					'',
					'',
					'',
					'',
					'exams',
					'',
					'TypeError',
					'/_app/immutable/entry/app.js:1:2\n/_app/immutable/chunks/chunk.js:3:4'
				],
				doubles: [0, 1]
			},
			{
				indexes: [ID],
				blobs: ['vital', 'cls', 'web', '1.4.0', '', '', '', '', 'home', '', '', ''],
				doubles: [0.12, 1]
			},
			{
				indexes: [ID],
				blobs: ['journey', 'sign_in', 'web', '1.4.0', 'ok', '', '', 'no', '', '', '', ''],
				doubles: [0, 1]
			},
			{
				indexes: [ID],
				blobs: [
					'journey',
					'data_load',
					'web',
					'1.4.0',
					'',
					'',
					'',
					'',
					'',
					'esse3.transcript.getBookingsByMatId',
					'',
					''
				],
				doubles: [40, 1]
			}
		]);
	});

	it('rejects a malformed envelope with a 400 and writes nothing', async () => {
		const { sink, writeDataPoint } = fakeSink();
		const handle = createTelemetry();
		const entry = { type: 'event', name: 'screen_view', attributes: { screen: 'home' } };
		const bodies = [
			'not json',
			'[]',
			'null',
			batch([entry], { v: 2 }),
			batch([entry], { id: 'ABCDEFGHIL' }),
			batch([entry], { id: 'abcdefghjk' }),
			batch([entry], { id: undefined }),
			batch([entry], { platform: 'windows' }),
			batch([entry], { platform: undefined }),
			batch([entry], { app: '' }),
			batch([entry], { app: 'x'.repeat(33) }),
			batch([entry], { app: '1.0 (alice)' }),
			batch([entry], { entries: { 0: entry } }),
			batch(Array.from({ length: 51 }, () => entry))
		];
		for (const body of bodies) {
			const response = await handle(post(body), sink);
			expect(response.status, JSON.stringify(body)).toBe(400);
			expect(response.headers.get(RelayHeader.error)).toBe('bad_request');
		}
		expect(writeDataPoint).not.toHaveBeenCalled();
	});

	it('refuses a body over the batch cap, by its declared or its actual size', async () => {
		const { sink, writeDataPoint } = fakeSink();
		const handle = createTelemetry();
		// Fetch's Request drops a hand-set content-length; the Worker's incoming requests carry one.
		const declaring = post('{}');
		Object.defineProperty(declaring, 'headers', {
			value: new Headers({ 'content-length': String(32 * 1024 + 1) })
		});
		const declared = await handle(declaring, sink);
		// A chunked body declares no length: the cap holds while reading it.
		const chunk = new TextEncoder().encode('x'.repeat(4096));
		let sent = 0;
		const chunked = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (sent++ < 9) controller.enqueue(chunk);
				else controller.close();
			}
		});
		const streamed = await handle(
			new Request(`http://localhost:5173${TELEMETRY_PATH}`, {
				method: 'POST',
				body: chunked,
				duplex: 'half'
			} as RequestInit),
			sink
		);
		const oversized = await handle(post(batch([], { pad: 'x'.repeat(32 * 1024) })), sink);
		for (const response of [declared, streamed, oversized]) {
			expect(response.status).toBe(413);
			expect(response.headers.get(RelayHeader.error)).toBe('body_too_large');
		}
		expect(writeDataPoint).not.toHaveBeenCalled();
	});

	it('takes POST only', async () => {
		const { sink, writeDataPoint } = fakeSink();
		const response = await createTelemetry()(
			new Request(`http://localhost:5173${TELEMETRY_PATH}`),
			sink
		);
		expect(response.status).toBe(405);
		expect(await response.json()).toMatchObject({ error: 'method_not_allowed' });
		expect(writeDataPoint).not.toHaveBeenCalled();
	});

	it("takes a native app's batch, checked against its own platform's entries", async () => {
		const { sink, writeDataPoint } = fakeSink();
		const request = {
			type: 'journey',
			name: 'request',
			ms: 120,
			attributes: { service: 'esse3', outcome: 'ok' }
		};
		const webOnly = [
			{ type: 'journey', name: 'data_load', ms: 1, attributes: { feature: 'esse3.a' } },
			{ type: 'vital', name: 'lcp', value: 1, attributes: {} },
			{ type: 'event', name: 'uncaught_error', attributes: { error_name: 'Error' } }
		];
		const handle = createTelemetry();
		const android = await handle(
			post(batch([request, ...webOnly], { platform: 'android', app: '2.1.0-nightly' })),
			sink
		);
		expect(android.status).toBe(204);
		expect(writeDataPoint.mock.calls.map(([point]) => point)).toEqual([
			{
				indexes: [ID],
				blobs: [
					'journey',
					'request',
					'android',
					'2.1.0-nightly',
					'ok',
					'',
					'esse3',
					'',
					'',
					'',
					'',
					''
				],
				doubles: [120, 1]
			}
		]);

		// Requests are a native app's journey: the web's are dropped.
		expect((await handle(post(batch([request])), sink)).status).toBe(204);
		expect(writeDataPoint).toHaveBeenCalledOnce();
	});

	it('drops entries the catalog does not allow on the web and keeps the rest', async () => {
		const { sink, writeDataPoint } = fakeSink();
		const ok = { type: 'event', name: 'screen_view', attributes: { screen: 'home' } };
		const dropped = [
			{ type: 'event', name: 'made_up', attributes: {} },
			{ type: 'journey', name: 'screen_view', ms: 1, attributes: {} },
			{ type: 'event', name: 'app_start', attributes: {} },
			{ type: 'vital', name: 'fid', value: 1, attributes: {} },
			{ type: 'metric', name: 'app_start', ms: 1, attributes: {} },
			{ type: 'event', name: 'screen_view', attributes: { screen: 'home', outcome: 'ok' } },
			{ type: 'event', name: 'screen_view', attributes: { route: 'home' } },
			{ type: 'event', name: 'screen_view', attributes: { screen: 'course/123' } },
			{ type: 'event', name: 'screen_view', attributes: { screen: 7 } },
			{ type: 'event', name: 'screen_view', attributes: ['home'] },
			{ type: 'event', name: 'screen_view' },
			{ type: 'event', name: 'handled_error', attributes: { outcome: 'Server said: no' } },
			{ type: 'journey', name: 'sign_in', ms: 1, attributes: { career_pick: 'maybe' } },
			{ type: 'event', name: 'screen_view', attributes: { screen: 'home' }, message: 'x' },
			'screen_view',
			null
		];
		const response = await createTelemetry()(post(batch([...dropped, ok, ...dropped])), sink);
		expect(response.status).toBe(204);
		expect(writeDataPoint).toHaveBeenCalledOnce();
		expect(writeDataPoint.mock.calls[0][0]?.blobs?.slice(0, 2)).toEqual(['event', 'screen_view']);
	});

	it('drops durations and vitals out of range', async () => {
		const { sink, writeDataPoint } = fakeSink();
		const journey = (ms: unknown) => ({ type: 'journey', name: 'exam_book', ms, attributes: {} });
		const vital = (name: string, value: unknown) => ({
			type: 'vital',
			name,
			value,
			attributes: {}
		});
		const response = await createTelemetry()(
			post(
				batch([
					journey(-1),
					journey(600_001),
					journey('12'),
					journey(null),
					journey(600_000),
					vital('lcp', -0.1),
					vital('lcp', 600_001),
					vital('cls', 100.5),
					vital('inp', 600_000),
					vital('cls', 100)
				])
			),
			sink
		);
		expect(response.status).toBe(204);
		expect(writeDataPoint.mock.calls.map(([point]) => point?.doubles)).toEqual([
			[600_000, 1],
			[600_000, 1],
			[100, 1]
		]);
	});

	it('keeps a stack only on uncaught errors, and only a short one made of frames', async () => {
		const { sink, writeDataPoint } = fakeSink();
		// One frame of exactly `length` characters.
		const frame = (length: number) => `/${'a'.repeat(length - 8)}.js:1:1`;
		const uncaught = (stack: unknown) => ({
			type: 'event',
			name: 'uncaught_error',
			attributes: { error_name: 'Error' },
			stack
		});
		const response = await createTelemetry()(
			post(
				batch([
					{
						type: 'event',
						name: 'handled_error',
						attributes: { outcome: 'ok' },
						stack: 'a.js:1:1'
					},
					{ type: 'journey', name: 'exam_book', ms: 1, attributes: {}, stack: 'a.js:1:1' },
					{ type: 'vital', name: 'lcp', value: 1, attributes: {}, stack: 'a.js:1:1' },
					uncaught(frame(601)),
					uncaught(42),
					uncaught('TypeError: no exam 123 for alice'),
					uncaught('at load (https://web.mybicocca.it/_app/a.js:1:1)'),
					uncaught('/_app/a.js:1:1\nsecret typed text'),
					uncaught('/_app/a.js?token=x y:1:1'),
					uncaught(frame(600))
				])
			),
			sink
		);
		expect(response.status).toBe(204);
		expect(writeDataPoint).toHaveBeenCalledOnce();
		expect(writeDataPoint.mock.calls[0][0]?.blobs?.[11]).toBe(frame(600));
	});

	it('allows thirty batches a minute per diagnostic id', async () => {
		const { sink, writeDataPoint } = fakeSink();
		let now = 0;
		const handle = createTelemetry(() => now);
		const entry = { type: 'event', name: 'screen_view', attributes: { screen: 'home' } };
		for (let i = 0; i < 30; i++) {
			expect((await handle(post(batch([entry])), sink)).status).toBe(204);
		}
		const limited = await handle(post(batch([entry])), sink);
		expect(limited.status).toBe(429);
		expect(limited.headers.get(RelayHeader.error)).toBe('too_many_requests');
		expect(writeDataPoint).toHaveBeenCalledTimes(30);

		const other = await handle(post(batch([entry], { id: 'ZZZZZZZZZZ' })), sink);
		expect(other.status).toBe(204);
		now = 60_000;
		expect((await handle(post(batch([entry])), sink)).status).toBe(204);
		expect(writeDataPoint).toHaveBeenCalledTimes(32);
	});

	it('checks a batch and answers 204 without a sink, as in dev and preview', async () => {
		const handle = createTelemetry();
		const entry = { type: 'event', name: 'screen_view', attributes: { screen: 'home' } };
		expect((await handle(post(batch([entry])))).status).toBe(204);
		expect((await handle(post(batch([entry], { v: 0 })))).status).toBe(400);
	});
});
