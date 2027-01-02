import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { midComputation } from '#lib/testing/midComputation.svelte.ts';
import { reloadIfCutShort } from './cutShort.svelte.ts';

const reload = vi.fn();
const shown = (persisted: boolean) =>
	window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

beforeEach(() => {
	vi.stubGlobal('window', new EventTarget());
	reload.mockClear();
	reloadIfCutShort(reload);
});
afterEach(() => vi.unstubAllGlobals());

it('loads a page again that comes back with a computation never ended', () => {
	midComputation(() => shown(true));
	expect(reload).toHaveBeenCalledOnce();
});

it('leaves a page alone that comes back whole, and one that was just loaded', () => {
	shown(true);
	midComputation(() => shown(false));
	expect(reload).not.toHaveBeenCalled();
});
