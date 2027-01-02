import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

/** Where /settings goes on to in a window as wide as given, or undefined where it stays the list. */
async function settings(containerQueries: boolean) {
	let window = 0;
	vi.stubGlobal('matchMedia', (query: string) => ({
		matches: window >= Number(/^\(min-width: (\d+)px\)$/.exec(query)?.[1]),
		addEventListener: () => {},
		removeEventListener: () => {}
	}));
	vi.stubGlobal('CSS', {
		supports: (feature: string) => containerQueries || !feature.includes('container-type')
	});
	const { load } = await import('./+page.ts');
	return (width: number): string | undefined => {
		window = width;
		try {
			load();
		} catch (error) {
			if (isRedirect(error)) return error.location;
			throw error;
		}
		return undefined;
	};
}

it('goes on to the first section where the list always stands beside it', async () => {
	const opened = await settings(true);
	expect(opened(1280)).toBe('/settings/appearance');
	expect(opened(1279)).toBeUndefined();
}, 60_000);

it('stays the list at any width without container queries, so that every section is in reach', async () => {
	const opened = await settings(false);
	expect(opened(1366)).toBeUndefined();
	expect(opened(1920)).toBeUndefined();
}, 60_000);
