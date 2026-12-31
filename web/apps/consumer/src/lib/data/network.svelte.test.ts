import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let says = true;
let answers = true;
const asked = vi.fn(async () => {
	if (!answers) throw new TypeError('Failed to fetch');
	return new Response();
});
const settled = () => vi.advanceTimersByTimeAsync(0);

/** What the browser says of its connection from now on, with the event it sends. */
async function browser(online: boolean) {
	says = online;
	window.dispatchEvent(new Event(online ? 'online' : 'offline'));
	await settled();
}

async function start() {
	vi.resetModules();
	const { network, whenBack } = await import('./network.svelte.ts');
	const back = vi.fn();
	const stop = whenBack(back);
	await settled();
	return { network, back, stop };
}

beforeEach(() => {
	vi.useFakeTimers();
	says = answers = true;
	asked.mockClear();
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('navigator', {
		get onLine() {
			return says;
		}
	});
	vi.stubGlobal('fetch', asked);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('asks nobody while the browser says that it is online', async () => {
	const { network, back } = await start();
	await browser(true);
	expect(network.online).toBe(true);
	expect(back).toHaveBeenCalledOnce();
	expect(asked).not.toHaveBeenCalled();
});

it.each([false, true])(
	'is online in a browser that is wrong (from the start: %s)',
	async (first) => {
		says = !first;
		const { network, back } = await start();
		if (!first) await browser(false);
		expect(asked).toHaveBeenCalledOnce();
		expect(network.online).toBe(true);
		expect(back).not.toHaveBeenCalled();
	}
);

it('is offline once no request arrives, until the browser says so', async () => {
	const { network, back } = await start();
	answers = false;
	await browser(false);
	expect(network.online).toBe(false);
	answers = true;
	await browser(true);
	expect(network.online).toBe(true);
	expect(back).toHaveBeenCalledOnce();
});

it('believes a browser that finds the connection while a request hangs', async () => {
	const { network } = await start();
	let fail!: (error: Error) => void;
	asked.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
	await browser(false);
	await browser(true);
	fail(new TypeError('Failed to fetch'));
	await settled();
	expect(asked).toHaveBeenCalledOnce();
	expect(network.online).toBe(true);
});

it('finds the connection again in a browser that never says so', async () => {
	const { network, back, stop } = await start();
	answers = false;
	await browser(false);
	await vi.advanceTimersByTimeAsync(20_000);
	expect(network.online).toBe(false);
	expect(back).not.toHaveBeenCalled();
	answers = true;
	await vi.advanceTimersByTimeAsync(10_000);
	expect(network.online).toBe(true);
	expect(back).toHaveBeenCalledOnce();
	stop();
	answers = false;
	await browser(false);
	await browser(true);
	expect(back).toHaveBeenCalledOnce();
	expect(vi.getTimerCount()).toBe(0);
});

it('is told to the pages only once the press under way has had its click', async () => {
	const { network, back } = await start();
	const pointer = (type: string) =>
		window.dispatchEvent(Object.assign(new Event(type), { pointerType: 'touch' }));
	for (const online of [false, true]) {
		pointer('pointerdown');
		answers = online;
		await browser(online);
		pointer('pointerup');
		await vi.advanceTimersByTimeAsync(40);
		expect(network.online).toBe(!online);
		pointer('click');
		await settled();
		expect(network.online).toBe(online);
	}
	// What was kept for the connection doesn't wait for the finger.
	expect(back).toHaveBeenCalledOnce();
});
