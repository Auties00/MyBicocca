import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LONGEST_MS, QUIET_MS, windowSettled } from './windowSettled.ts';

describe('windowSettled', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	const watched = () => {
		const page = new EventTarget() as unknown as Window;
		const settled = vi.fn();
		void windowSettled(page).then(settled);
		return { page, settled };
	};

	it('waits a moment where the window keeps its size', async () => {
		const { settled } = watched();
		await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
		expect(settled).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(settled).toHaveBeenCalledOnce();
	});

	it('waits on after each change of its size', async () => {
		const { page, settled } = watched();
		await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
		page.dispatchEvent(new Event('resize'));
		await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
		expect(settled).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(settled).toHaveBeenCalledOnce();
	});

	it('waits no longer than it may for a window that never rests', async () => {
		const { page, settled } = watched();
		for (let ms = 0; ms < LONGEST_MS; ms += 100) {
			expect(settled).not.toHaveBeenCalled();
			page.dispatchEvent(new Event('resize'));
			await vi.advanceTimersByTimeAsync(100);
		}
		expect(settled).toHaveBeenCalledOnce();
	});
});
