import { describe, expect, it, vi } from 'vitest';
import { pageFirstFromNetwork } from './navigation.ts';

const gone = () => Promise.reject(new TypeError('Failed to fetch'));
const none = Promise.resolve(undefined);

describe('a page load', () => {
	it('is the network’s, and never looks at the kept page while it answers', async () => {
		const kept = vi.fn(async () => new Response('kept'));
		const load = async () => new Response('new');
		expect(await (await pageFirstFromNetwork(none, load, kept)).text()).toBe('new');
		expect(kept).not.toHaveBeenCalled();
	});

	it('is the network’s even when that is an error of the host', async () => {
		const load = async () => new Response('down', { status: 503 });
		const answer = await pageFirstFromNetwork(none, load, async () => new Response('kept'));
		expect(answer.status).toBe(503);
	});

	it('uses the request the browser already made, without a second one', async () => {
		const load = vi.fn(gone);
		const preloaded = Promise.resolve(new Response('preloaded'));
		const answer = await pageFirstFromNetwork(preloaded, load, async () => new Response('kept'));
		expect(await answer.text()).toBe('preloaded');
		expect(load).not.toHaveBeenCalled();
	});

	it('is the kept page when the network fails, in either request', async () => {
		const kept = async () => new Response('kept');
		expect(await (await pageFirstFromNetwork(none, gone, kept)).text()).toBe('kept');
		expect(await (await pageFirstFromNetwork(gone(), gone, kept)).text()).toBe('kept');
	});

	it('is the browser’s own error with neither', async () => {
		expect((await pageFirstFromNetwork(none, gone, async () => undefined)).type).toBe('error');
		expect((await pageFirstFromNetwork(none, gone, gone)).type).toBe('error');
	});
});
