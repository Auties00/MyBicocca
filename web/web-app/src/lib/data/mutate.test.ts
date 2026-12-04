import { afterEach, describe, expect, it, vi } from 'vitest';
import { telemetry, type Span } from '#lib/telemetry/index.ts';
import { DataFailure } from './errors.ts';
import { mutate } from './query.svelte.ts';

function spySpan() {
	const span = { journey: 'exam_book', stop: vi.fn(), fail: vi.fn() } satisfies Span;
	const start = vi.spyOn(telemetry, 'start').mockReturnValue(span);
	return { span, start };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('mutate', () => {
	it('times a named write as its journey', async () => {
		const { span, start } = spySpan();
		expect(await mutate(async () => 'booked', { name: 'exam_book' })).toBe('booked');
		expect(start).toHaveBeenCalledWith('exam_book');
		expect(span.stop).toHaveBeenCalledWith('ok');
		expect(span.fail).not.toHaveBeenCalled();
	});

	it("ends a failed write's journey with the failure, and still throws it", async () => {
		const { span } = spySpan();
		const error = new DataFailure({ kind: 'offline' });
		await expect(
			mutate(() => Promise.reject(error), { name: 'exam_cancel' })
		).rejects.toBeInstanceOf(DataFailure);
		expect(span.fail).toHaveBeenCalledWith(error);
		expect(span.stop).not.toHaveBeenCalled();
	});

	it('leaves a write without a name untimed', async () => {
		const { start } = spySpan();
		await mutate(async () => undefined);
		expect(start).not.toHaveBeenCalled();
	});
});
