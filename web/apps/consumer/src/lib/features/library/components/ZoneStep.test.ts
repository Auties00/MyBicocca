import type { AffluencesReservationSiteInfo } from '@mybicocca/data-api/affluences';
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { Query } from '#lib/data/query.svelte.ts';
import ZoneStep from './ZoneStep.svelte';

it('draws the bars of the zones to come from the start, unseen, so that their rows never grow', () => {
	const info = { data: undefined, error: undefined } as Query<AffluencesReservationSiteInfo>;
	const { body } = render(ZoneStep, { props: { siteId: 'a', info } });
	const rows = body.match(/<li[^>]*>[\s\S]*?<\/li>/g) ?? [];
	expect(rows).toHaveLength(4);
	for (const row of rows) {
		// Before the gate opens: hidden from sight, and all there.
		expect(row).toMatch(/^<li class="[^"]*\bearly\b/);
		expect(row.match(/class="sk\b/g)).toHaveLength(3);
	}
});
