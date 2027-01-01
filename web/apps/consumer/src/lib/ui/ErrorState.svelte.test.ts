import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toDataError } from '#lib/data/errors.ts';
import { errorMessage } from '#lib/data/errorMessage.ts';
import { StorageNotAnswering } from '#lib/data/idb.ts';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

/** Settles as the press a test holds is over. */
const press = vi.hoisted(() => ({ over: Promise.resolve() }));
vi.mock('#lib/ui/steady.svelte.ts', () => ({ pressOver: () => press.over }));
vi.mock('#lib/data/network.svelte.ts', () => ({
	network: { online: true },
	whenBack: () => () => undefined
}));

const silent = errorMessage(toDataError(new StorageNotAnswering()));
let page: Document;
let shown: object | undefined;
let wait: number;

/** What the page says of `message`, above data already there unless `props` say otherwise. */
async function say(message: string, props: { variant?: 'page'; asked?: boolean } = {}) {
	const { default: ErrorState, MAY_ANSWER_MS } = await import('./ErrorState.svelte');
	wait = MAY_ANSWER_MS;
	shown = mount(ErrorState, { target: page.body, props: { message, variant: 'stale', ...props } });
	flushSync();
	/* Nothing to say yet is no element at all: the box around it goes by `:empty`. */
	if (page.body.textContent === '') expect(page.body.children).toHaveLength(0);
	return () => {
		flushSync();
		return page.body.textContent?.includes(message) ?? false;
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	page = stubPage().document as unknown as Document;
});
afterEach(async () => {
	if (shown) await unmount(shown);
	shown = undefined;
	press.over = Promise.resolve();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('says above the data that the storage gives no answer only once that lasts, between presses', async () => {
	const said = await say(silent);
	await vi.advanceTimersByTimeAsync(wait - 1);
	expect(said()).toBe(false);
	let lift!: () => void;
	press.over = new Promise((resolve) => (lift = resolve));
	await vi.advanceTimersByTimeAsync(1);
	expect(said()).toBe(false);
	lift();
	await vi.advanceTimersByTimeAsync(0);
	expect(said()).toBe(true);
}, 60_000);

it('says any other failure at once, above the data and in place of it', async () => {
	expect((await say(m.common_error_unavailable()))()).toBe(true);
	await unmount(shown as object);
	expect((await say(m.common_error_unavailable(), { variant: 'page' }))()).toBe(true);
}, 60_000);

it('in place of the data it says that the storage is still read, and what to do only once that lasts', async () => {
	for (const message of [silent, `${m.map_rooms_load_failed()} ${silent}`]) {
		const said = await say(message, { variant: 'page' });
		await vi.advanceTimersByTimeAsync(wait - 1);
		expect(said()).toBe(false);
		expect(page.body.textContent).toContain(m.common_error_storage_slow());
		expect(page.querySelector('[role="alert"], button')).toBeNull();
		await vi.advanceTimersByTimeAsync(1);
		expect(said()).toBe(true);
		expect(page.body.textContent).not.toContain(m.common_error_storage_slow());
		await unmount(shown as object);
		shown = undefined;
	}
}, 60_000);

it('says at once what a press asked for and nothing asks for again', async () => {
	expect((await say(silent, { asked: true }))()).toBe(true);
	await unmount(shown as object);
	expect((await say(silent, { asked: true, variant: 'page' }))()).toBe(true);
}, 60_000);

it('gives the storage a moment more where the device slept over the wait', async () => {
	const said = await say(silent);
	vi.setSystemTime(Date.now() + 3_600_000);
	await vi.advanceTimersByTimeAsync(wait);
	expect(said()).toBe(false);
	await vi.advanceTimersByTimeAsync(500);
	expect(said()).toBe(true);
}, 60_000);
