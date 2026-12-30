import { render } from 'svelte/server';
import { afterEach, expect, it, vi } from 'vitest';
import MoodleRemoteBrowser from './MoodleRemoteBrowser.svelte';

afterEach(() => vi.unstubAllGlobals());

it('has the way back to the app from the start, before the university’s page and outside it', () => {
	/* Its end, which a render on the server runs too, looks for Turnstile's there. */
	vi.stubGlobal('window', {});
	const props = { onauthenticated: () => {}, ongiveup: () => {} };
	const { body } = render(MoodleRemoteBrowser, { props });
	const back = body.indexOf('<button');
	const stage = body.search(/class="stage\b/);
	expect(back).toBeGreaterThan(-1);
	expect(stage).toBeGreaterThan(back);
	expect(body.slice(back, stage)).toMatch(/Torna all’app|Back to the app/);
	expect(body.slice(back, stage)).not.toContain('disabled');
});
