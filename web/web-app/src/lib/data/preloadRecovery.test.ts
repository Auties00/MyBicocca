import { describe, expect, it, vi } from 'vitest';
import { installPreloadRecovery, type PreloadRecoveryOptions } from './preloadRecovery.ts';

function memoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => void map.set(key, value)
	};
}

function setup(options: Partial<PreloadRecoveryOptions> = {}) {
	const target = new EventTarget();
	const reload = vi.fn();
	const isStale = vi.fn(options.isStale ?? (() => Promise.resolve(true)));
	const dispose = installPreloadRecovery({
		target,
		storage: memoryStorage(),
		isOnline: () => true,
		isStarting: () => false,
		reload,
		now: () => 100_000,
		...options,
		isStale
	});
	/** Dispatches the error and waits for the version check it sets off. */
	const fail = async () => {
		target.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
		await new Promise((done) => setTimeout(done));
	};
	return { fail, reload, isStale, dispose };
}

describe('installPreloadRecovery', () => {
	it('reloads at once when the code of the first page does not load', async () => {
		const { fail, reload, isStale } = setup({
			isStale: () => Promise.resolve(false),
			isStarting: () => true
		});
		await fail();
		expect(isStale).not.toHaveBeenCalled();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('keeps the error of a starting app from surfacing, as it reloads', async () => {
		const target = new EventTarget();
		installPreloadRecovery({
			target,
			storage: memoryStorage(),
			isOnline: () => true,
			isStarting: () => true,
			isStale: () => Promise.resolve(false),
			reload: vi.fn(),
			now: () => 100_000
		});
		const event = new Event('vite:preloadError', { cancelable: true });
		target.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(true);
	});

	it('reloads a starting app only once within the cooldown', async () => {
		const { fail, reload } = setup({ isStarting: () => true });
		await fail();
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('reloads once a new version is deployed', async () => {
		const { fail, reload } = setup();
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('leaves a chunk cut off by leaving the page alone', async () => {
		const { fail, reload, isStale } = setup({ isStale: () => Promise.resolve(false) });
		await fail();
		expect(isStale).toHaveBeenCalledTimes(1);
		expect(reload).not.toHaveBeenCalled();
	});

	it('does not reload when the version cannot be read', async () => {
		const { fail, reload } = setup({ isStale: () => Promise.reject(new Error('aborted')) });
		await fail();
		expect(reload).not.toHaveBeenCalled();
	});

	it('still reloads for a new version after a chunk failed for another reason', async () => {
		let stale = false;
		const { fail, reload } = setup({ isStale: () => Promise.resolve(stale) });
		await fail();
		stale = true;
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('does not reload while offline', async () => {
		const { fail, reload, isStale } = setup({ isOnline: () => false });
		await fail();
		expect(isStale).not.toHaveBeenCalled();
		expect(reload).not.toHaveBeenCalled();
	});

	it('suppresses repeated reloads within the cooldown window and allows recovery afterwards', async () => {
		let time = 100_000;
		const { fail, reload } = setup({ now: () => time, cooldownMs: 30_000 });
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);

		time += 10_000;
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);

		time += 25_000;
		await fail();
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it('tolerates unavailable sessionStorage without throwing', async () => {
		const denied = () => {
			throw new Error('denied');
		};
		const { fail, reload } = setup({ storage: { getItem: denied, setItem: denied } });
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('stops listening once disposed', async () => {
		const { fail, reload, dispose } = setup();
		dispose();
		await fail();
		expect(reload).not.toHaveBeenCalled();
	});
});
