import { flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { midComputation } from '#lib/testing/midComputation.svelte.ts';
import { textScale } from './textScale.ts';

afterEach(() => vi.unstubAllGlobals());

it('follows a change of the text size, also one that comes in the middle of a computation', () => {
	let scale = '1';
	const page = new EventTarget();
	vi.stubGlobal('window', page);
	// A browser's are global too, which Node's are not: a plain listener must fail by what it does.
	vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
	vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
	vi.stubGlobal('document', { documentElement: {} });
	vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => scale }));
	const seen: number[] = [];
	const stop = $effect.root(() => {
		$effect(() => void seen.push(textScale()));
	});
	flushSync();
	scale = '1.3';
	midComputation(() => window.dispatchEvent(new Event('mybicocca:textsize')));
	flushSync();
	expect(seen).toEqual([1, 1.3]);
	stop();
});
