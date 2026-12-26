import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ load: vi.fn(async () => {}), listen: vi.fn() }));

vi.mock('$app/state', () => ({ updated: { check: async () => false } }));
vi.mock('#lib/features/settings/languageStrategy.ts', () => ({}));
vi.mock('#lib/polyfills.ts', () => ({}));
vi.mock('#lib/data/preloadRecovery.ts', () => ({ installPreloadRecovery: () => {} }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { load: calls.load } }));
vi.mock('#lib/features/auth/moodleHandoffStore.ts', () => ({ sweepHandoffs: async () => {} }));
vi.mock('#lib/telemetry/install.ts', () => ({ installTelemetry: () => {} }));
vi.mock('#lib/ui/emptyRowsOnPaper.ts', () => ({ installEmptyRowsOnPaper: () => {} }));
vi.mock('#lib/ui/opener.ts', () => ({ installOpenerTracking: () => {} }));
vi.mock('#lib/ui/pressWhileTyping.ts', () => ({ installPressWhileTyping: () => {} }));

/** The app starting at `pathname`, as far as it goes before anything it waits for. */
async function started(pathname: string) {
	vi.stubGlobal('window', { location: { pathname }, addEventListener: calls.listen });
	const { init } = await import('./hooks.client.ts');
	void init();
}

describe('the app starting', () => {
	beforeEach(() => {
		vi.resetModules();
		calls.load.mockClear();
		calls.listen.mockClear();
		vi.stubGlobal('HTMLElement', { prototype: { popover: '', showPopover: '', inert: false } });
	});
	afterEach(() => vi.unstubAllGlobals());

	it('hears back and forward before anything it waits for, and so before SvelteKit', async () => {
		await started('/login');
		expect(calls.listen).toHaveBeenCalledWith('popstate', expect.any(Function), { capture: true });
	});

	it('reads the stored accounts, but never in the document of the E-Learning sign-in', async () => {
		await started('/login');
		expect(calls.load).toHaveBeenCalledOnce();
		calls.load.mockClear();
		vi.resetModules();
		await started('/login/moodle-remote');
		expect(calls.load).not.toHaveBeenCalled();
	});
});
