import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageFirstFromNetwork } from './navigation.ts';

const gone = () => Promise.reject(new TypeError('Failed to fetch'));
const none = Promise.resolve(undefined);

describe('a page load', () => {
	it('is the network’s, and never looks at the kept page while it answers', async () => {
		const kept = vi.fn(async () => new Response('kept'));
		const load = async () => new Response('new');
		expect(await (await pageFirstFromNetwork(none, load, gone, kept)).text()).toBe('new');
		expect(kept).not.toHaveBeenCalled();
		/* A browser that preloads nothing. */
		expect(await (await pageFirstFromNetwork(undefined, load, gone, kept)).text()).toBe('new');
	});

	it('is the network’s even when that is an error of the host', async () => {
		const load = async () => new Response('down', { status: 503 });
		const answer = await pageFirstFromNetwork(none, load, gone, async () => new Response('kept'));
		expect(answer.status).toBe(503);
	});

	it('uses the request the browser already made, without a second one', async () => {
		const load = vi.fn(gone);
		const preloaded = Promise.resolve(new Response('preloaded'));
		const answer = await pageFirstFromNetwork(
			preloaded,
			load,
			gone,
			async () => new Response('kept')
		);
		expect(await answer.text()).toBe('preloaded');
		expect(load).not.toHaveBeenCalled();
	});

	it('is the kept page when the network fails, in either request', async () => {
		const kept = async () => new Response('kept');
		expect(await (await pageFirstFromNetwork(none, gone, gone, kept)).text()).toBe('kept');
		expect(await (await pageFirstFromNetwork(gone(), gone, gone, kept)).text()).toBe('kept');
	});

	it('is the browser’s own error with neither', async () => {
		expect((await pageFirstFromNetwork(none, gone, gone, async () => undefined)).type).toBe(
			'error'
		);
		expect((await pageFirstFromNetwork(none, gone, gone, gone)).type).toBe('error');
	});

	describe('that is slow to come', () => {
		beforeEach(() => void vi.useFakeTimers());
		afterEach(() => void vi.useRealTimers());
		const after = (ms: number, text: string) => () =>
			new Promise<Response>((done) => setTimeout(done, ms, new Response(text)));

		it('is asked for beside the first after a second, and is whichever comes first', async () => {
			for (const [first, second, shown] of [
				[60_000, 100, 'second'],
				[1_050, 100, 'first']
			] as const) {
				const beside = vi.fn(after(second, 'second'));
				const kept = vi.fn(async () => new Response('kept'));
				const answer = pageFirstFromNetwork(none, after(first, 'first'), beside, kept);
				await vi.advanceTimersByTimeAsync(999);
				expect(beside).not.toHaveBeenCalled();
				await vi.advanceTimersByTimeAsync(101);
				expect(await (await answer).text()).toBe(shown);
				expect(beside).toHaveBeenCalledOnce();
				expect(kept).not.toHaveBeenCalled();
			}
		});

		it('is still the first one’s answer when the second fails or is refused', async () => {
			const refused = async () => new Response('down', { status: 503 });
			for (const beside of [gone, refused]) {
				const answer = pageFirstFromNetwork(none, after(5_000, 'first'), beside, gone);
				await vi.advanceTimersByTimeAsync(5_000);
				expect(await (await answer).text()).toBe('first');
			}
		});

		it('is the kept page as soon as the first fails, the second still on its way', async () => {
			const fails = () =>
				new Promise<Response>((_, fail) => setTimeout(fail, 2_000, new TypeError('offline')));
			const kept = async () => new Response('kept');
			const answer = pageFirstFromNetwork(none, fails, after(60_000, 'second'), kept);
			await vi.advanceTimersByTimeAsync(2_000);
			expect(await (await answer).text()).toBe('kept');
		});

		it('is asked for once when it has come or failed by then', async () => {
			const beside = vi.fn(gone);
			const kept = async () => new Response('kept');
			await pageFirstFromNetwork(none, async () => new Response('first'), beside, kept);
			expect(await (await pageFirstFromNetwork(none, gone, beside, kept)).text()).toBe('kept');
			await vi.advanceTimersByTimeAsync(10_000);
			expect(beside).not.toHaveBeenCalled();
		});
	});
});
