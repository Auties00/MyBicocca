import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import SimulatorPage from './SimulatorPage.svelte';

vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<object>()),
	query: () => ({ data: undefined, error: undefined, status: 'pending', refresh: () => {} })
}));

it('holds the place of the simulator with the panel itself, unseen, while the average loads', () => {
	for (const kind of ['weighted', 'arithmetic']) {
		const url = new URL(`https://app.test/profile/simulator?kind=${kind}`);
		const { body } = render(SimulatorPage, { props: { url } });
		const room =
			/<div class="[^"]*\broom\b[^"]*" inert[^>]*>([\s\S]*?)<div class="[^"]*\bpanel-skeleton\b/.exec(
				body
			)?.[1] ?? '';
		// Every line the panel will have: its fields, and what the average is reckoned on.
		expect(room.match(/<input\b[^>]*inputmode/g)).toHaveLength(kind === 'weighted' ? 3 : 2);
		expect(room).toMatch(/class="[^"]*\bbasis\b/);
		expect(room).toMatch(/class="[^"]*\bprompt\b/);
	}
});
