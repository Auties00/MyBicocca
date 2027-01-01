import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cache, invalidate, query, type Query } from './query.svelte.ts';

/** The page's window: there before the modules are, which watch it from then on. */
const view = vi.hoisted(
	() => (globalThis.window = new EventTarget() as Window & typeof globalThis)
);
let stop: (() => void) | undefined;
const tell = (type: string) =>
	view.dispatchEvent(Object.assign(new Event(type), { pointerType: 'touch' }));
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
	stop?.();
	tell('pointercancel');
	await after(0);
	await cache.remove(['acct']);
	vi.useRealTimers();
});

const KEY = ['acct', 'a', 'list'] as const;

/** A page's list, once it has loaded; `answer` is what the next load gives. */
async function opened() {
	const service = { answer: async (): Promise<string[]> => ['first'] };
	let list!: Query<string[]>;
	stop = $effect.root(() => {
		list = query(() => ({ key: KEY, load: () => service.answer() }));
	});
	flushSync();
	await after(0);
	expect(list.data).toEqual(['first']);
	return { list, service };
}

it('neither brings nor takes "not updated" while a finger is on the page', async () => {
	const { list, service } = await opened();
	for (const fails of [true, false]) {
		service.answer = async () => {
			if (fails) throw new TypeError('Failed to fetch');
			return ['first', 'second'];
		};
		tell('pointerdown');
		invalidate(KEY);
		await after(80);
		tell('pointerup');
		await after(40);
		expect(list.error !== undefined).toBe(!fails);
		expect(list.data).toEqual(['first']);
		tell('click');
		await after(0);
		expect(list.error !== undefined).toBe(fails);
	}
	expect(list.data).toEqual(['first', 'second']);
});

it('has the answer to a reload once that is done, also where a finger came meanwhile', async () => {
	const { list, service } = await opened();
	service.answer = async () => ['second'];
	tell('pointerdown');
	const read = list.refresh().then(() => list.data);
	await after(2000);
	expect(await read).toEqual(['second']);
});

it('takes the data of an account signed out off the page at once', async () => {
	const { list, service } = await opened();
	tell('pointerdown');
	service.answer = async () => ['late'];
	invalidate(KEY);
	await after(10);
	await cache.remove(['acct', 'a']);
	expect(list.data).toBeUndefined();
	await after(2000);
	expect(list.data).toBeUndefined();
});
