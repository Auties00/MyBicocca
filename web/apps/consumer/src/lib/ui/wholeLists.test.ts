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
		['features/forum/components/DiscussionRow.svelte', '.subject'],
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
			for (const width of [195, 320, 1280])
				expect(styles('ui/ListGroup.svelte', name, width)).toMatchObject(rule);
			expect(styles('ui/ListGroup.svelte', name, 390, true)).toMatchObject(rule);
		}
	});

	it('a section in the index beside the list, whose column is as narrow in a wide window', () => {
		for (const width of [1024, 1280, 1920])
			expect(
				cut(styles('features/course/components/content/SectionIndex.svelte', '.name', width))
			).toBe(false);
	});

	it('the quiz over its attempt, on two lines, and in enlarged text only on the page', () => {
		const bar = 'features/quiz/components/AttemptBar.svelte';
		for (const width of [320, 390, 768])
			expect(styles(bar, '.name', width)).toMatchObject({ '-webkit-line-clamp': '2' });
		expect(styles(bar, '.name', 390)).not.toHaveProperty('white-space');
		// Out of sight, not gone: a pixel wide they count as cut (whenCut), and the page says both.
		for (const width of [390, 600])
			expect(styles(bar, '.titles', width, true)).toMatchObject({
				'block-size': '1px',
				'clip-path': 'inset(50%)'
			});
		for (const text of ['.course', '.name']) {
			expect(styles(bar, text, 390, true)).toMatchObject({
				'inline-size': '1px',
				'white-space': 'nowrap',
				overflow: 'hidden'
			});
			expect(styles(bar, text, 768, true)).not.toHaveProperty('inline-size');
		}
		expect(styles(bar, '.titles', 768, true)).not.toHaveProperty('clip-path');
	});

	it('the recording to go on with is named whole at every width: letters set wider apart need the lines', () => {
		const card = 'features/course/components/ContinueWatching.svelte';
		for (const name of ['.open', '.where'])
			for (const width of [195, 375, 1280])
				expect(cut(styles(card, name, width)), `${name}, ${width} px`).toBe(false);
	});

	it('the buttons under a quiz: only in enlarged text the last may go under the others', () => {
		const dock = 'features/quiz/components/AttemptDock.svelte';
		expect(styles(dock, '.moves', 320)).not.toHaveProperty('flex-wrap');
		expect(styles(dock, '.moves', 390, true)).toMatchObject({ 'flex-wrap': 'wrap' });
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

	it('two people named in a line of the forum are never cut: the line breaks between them', () => {
		const row = 'features/forum/components/DiscussionRow.svelte';
		for (const width of [195, 320, 390, 430, 1280]) {
			expect(cut(styles(row, '.who', width)), `${width} px`).toBe(false);
			expect(cut(styles(row, '.who', width, true)), `${width} px, enlarged`).toBe(false);
		}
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
