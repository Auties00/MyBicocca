import { describe, expect, it } from 'vitest';
import { cut, styles } from '#lib/testing/styles.ts';

/*
 * On a phone 320 px wide "Laboratorio di Programmazione Web" ended in an ellipsis, on a page zoomed to
 * 200% (195 px) so did "Forum di discussione" and "traccia.pdf".
 */
describe('a list names things in full on a small phone, on a zoomed page and in enlarged text', () => {
	it.each([
		['features/assignment/components/DraftFiles.svelte', '.name'],
		['features/assignment/components/FileList.svelte', '.name'],
		['features/calendar/components/AgendaRow.svelte', '.title'],
		['features/calendar/components/AgendaRow.svelte', '.sub'],
		['features/course/components/content/Blocks.svelte', '.label'],
		['features/course/components/content/FolderDialog.svelte', '.name'],
		['features/course/components/content/ModuleRow.svelte', '.name'],
		['features/course/components/video/Playlist.svelte', '.section'],
		['features/forum/components/AnnouncementsCard.svelte', '.subject'],
		['features/forum/components/DiscussionRow.svelte', '.subject'],
		['features/forum/components/DiscussionRow.svelte', '.who'],
		['features/library/components/ZoneStep.svelte', '.detail'],
		['features/map/components/RoomDetail.svelte', '.context'],
		['features/map/components/RoomDetail.svelte', '.meta'],
		['features/services/components/DeadlineRow.svelte', '.title']
	])('%s %s', (component, name) => {
		for (const width of [195, 320, 360, 389])
			expect(cut(styles(component, name, width)), `${width} px`).toBe(false);
		for (const width of [320, 390, 1280])
			expect(cut(styles(component, name, width, true)), `${width} px, enlarged`).toBe(false);
		// A wide window keeps the lines as designed, so that this finds what it looks for.
		expect(cut(styles(component, name, 1280))).toBe(true);
	});

	it('the heading of a list keeps its words there: what stands beside it goes under it', () => {
		for (const [name, rule] of [
			['.head', { 'flex-wrap': 'wrap' }],
			['.heading', { flex: '1 1 min(8rem, 100%)' }]
		] as const) {
			expect(styles('ui/ListGroup.svelte', name, 279)).toMatchObject(rule);
			expect(styles('ui/ListGroup.svelte', name, 390, true)).toMatchObject(rule);
		}
		expect(styles('ui/ListGroup.svelte', '.head', 280)).not.toHaveProperty('flex-wrap');
	});

	it('the recording to go on with is named whole at every width: letters set wider apart need the lines', () => {
		const card = 'features/course/components/ContinueWatching.svelte';
		for (const name of ['.title', '.section'])
			for (const width of [195, 375, 1280])
				expect(cut(styles(card, name, width)), `${name}, ${width} px`).toBe(false);
	});

	it('the timetable of a room, whose closures are drawn otherwise', () => {
		const room = 'features/map/components/RoomDetail.svelte';
		expect(cut(styles(room, '.title', 1280))).toBe(true);
		for (const [width, large] of [
			[195, false],
			[389, false],
			[1280, true]
		] as const)
			expect(styles(room, '.slot:not(.closure) .title', width, large)).toMatchObject({
				display: 'block',
				'-webkit-line-clamp': 'none'
			});
	});

	it('two people named in a line of the forum fit no phone', () => {
		const row = 'features/forum/components/DiscussionRow.svelte';
		expect([390, 430].map((width) => cut(styles(row, '.who', width)))).toEqual([false, false]);
	});

	it('a deadline has its name whole on every phone', () => {
		const row = 'features/services/components/DeadlineRow.svelte';
		expect([390, 430, 599].map((width) => cut(styles(row, '.title', width)))).toEqual([
			false,
			false,
			false
		]);
	});

	it('WebKit un-cuts it too on a page zoomed in place: it keeps the clamp of a box that had one', () => {
		expect(
			styles('features/course/components/content/ModuleRow.svelte', '.name', 195)[
				'-webkit-line-clamp'
			]
		).toBe('none');
	});
});

it('on a zoomed page a name in the contents of a course goes under what stands before it', () => {
	for (const [component, name] of [
		['ModuleRow', '.text'],
		['SectionCard', '.titles']
	]) {
		const rules = (width: number) =>
			styles(`features/course/components/content/${component}.svelte`, name, width);
		expect(rules(195)['grid-area']).toBe('2 / 1 / 3 / -1');
		expect(rules(280)).not.toHaveProperty('grid-area');
	}
});
