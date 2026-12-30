import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { styles } from '#lib/testing/styles.ts';
import DiscussionsSkeleton from './components/DiscussionsSkeleton.svelte';

const ROW = 'features/forum/components/DiscussionRow.svelte';
const LOADING = 'features/forum/components/DiscussionRowSkeleton.svelte';

/*
 * In text at 200 % the announcements came 96 px high and grew twice, once with their bars and once with
 * what they stood for: a course's forums under them shifted by 0.14 on a tablet, in Chromium.
 */
describe('a discussion that is loading', () => {
	it('has its bars from the start, unseen, and so its height', () => {
		const { body } = render(DiscussionsSkeleton);
		expect(body.match(/class="row early/g)).toHaveLength(5);
		// The avatar, the subject, the time, two lines of the message and who wrote it.
		expect(body.match(/class="sk/g)).toHaveLength(5 * 6);
	});

	it.each([
		['.row', ['display', 'grid-template-columns', 'gap', 'padding']],
		['.main', ['display', 'grid-template-columns', 'gap']],
		['.subject', ['font']],
		['.when', ['font', 'justify-self', 'order', 'padding-block-start']],
		['.preview', ['font', 'font-size', 'grid-column']],
		['.foot', ['grid-column', 'margin-block-start']]
	])('stands as the discussion will: %s', (part, properties) => {
		for (const width of [195, 390, 768, 1280])
			for (const large of [false, true]) {
				const [loading, there] = [LOADING, ROW].map((row) => styles(row, part, width, large));
				for (const property of properties)
					expect(loading[property], `${property} at ${width} px`).toBe(there[property]);
			}
	});

	it('is the same on a forum’s page and in both states of the announcements', () => {
		for (const component of ['DiscussionsSkeleton', 'AnnouncementsCard', 'ForumsTab'])
			expect(
				readFileSync(new URL(`components/${component}.svelte`, import.meta.url), 'utf8')
			).toContain('<DiscussionRowSkeleton shown={gate.visible} {index} />');
	});
});
