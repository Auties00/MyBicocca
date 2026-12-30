import { afterEach, describe, expect, it, vi } from 'vitest';
import { beforeSent, NetworkError, ServiceDownError } from '#lib/api/errors.ts';
import { DataFailure } from './errors.ts';
import { sendAndCheck, UnclearWrite } from './unclear.ts';

const fails = (error: unknown) => () => Promise.reject(error);

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('sendAndCheck', () => {
	it('asks nothing after an answer', async () => {
		const done = vi.fn();
		await sendAndCheck(() => Promise.resolve(), done);
		expect(done).not.toHaveBeenCalled();
	});

	it.each([
		['refused', new DataFailure({ kind: 'rejected', service: 'esse3', status: 422, message: '' })],
		['never signed in', new ServiceDownError('esse3', 'maintenance')],
		[
			'no token for it in time',
			new DataFailure(
				{ kind: 'timeout' },
				{ cause: beforeSent(new DOMException('timed out', 'TimeoutError')) }
			)
		]
	])('%s: it was not done', async (_, error) => {
		const done = vi.fn();
		await expect(sendAndCheck(fails(error), done)).rejects.toBe(error);
		expect(done).not.toHaveBeenCalled();
	});

	it('offline before it was sent, it was not done; offline since, nobody knows', async () => {
		const gone = new NetworkError('gone', { offline: true });
		vi.stubGlobal('navigator', { onLine: false });
		await expect(sendAndCheck(fails(gone), async () => false)).rejects.toBe(gone);

		vi.stubGlobal('navigator', { onLine: true });
		await expect(sendAndCheck(fails(gone), async () => false)).rejects.toBeInstanceOf(UnclearWrite);
	});

	it('waits ten seconds at most for what the service holds', async () => {
		vi.useFakeTimers();
		const lost = new DOMException('timed out', 'TimeoutError');
		const sent = sendAndCheck(fails(lost), () => new Promise(() => {}));
		const told = expect(sent).rejects.toMatchObject({ error: { kind: 'timeout' }, cause: lost });
		await vi.advanceTimersByTimeAsync(10_000);
		await told;
	});
});
