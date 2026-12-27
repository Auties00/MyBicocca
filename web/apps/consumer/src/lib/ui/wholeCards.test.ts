import { describe, expect, it } from 'vitest';
import { cut, styles } from '#lib/testing/styles.ts';

/*
 * On a page zoomed to 200% (195 px) the room of an exam, "U4-08", ended in an ellipsis, on a phone 320 px
 * wide "Sportello 3" and the name of the course.
 */
describe('a card says all of it on a small phone, on a zoomed page and in enlarged text', () => {
	it.each([
		['ui/BookingCard.svelte', '.title'],
		['ui/BookingCard.svelte', '.subtitle'],
		['ui/BookingCard.svelte', '.place span'],
		['ui/Stat.svelte', '.line .caption'],
		['features/course/components/video/VideoPlayer.svelte', '.course-title'],
		['features/elearning/components/CourseCard.svelte', '.link'],
		['features/elearning/components/CourseCard.svelte', '.name'],
		['features/elearning/components/CourseCard.svelte', '.code'],
		['features/payments/components/InvoiceTicket.svelte', '.title'],
		['features/profile/components/StatTile.svelte', '.caption'],
		['features/results/components/PendingCard.svelte', '.title']
	])('%s %s', (component, name) => {
		for (const width of [195, 320, 360, 389])
			expect(cut(styles(component, name, width)), `${width} px`).toBe(false);
		for (const width of [320, 390, 1280])
			expect(cut(styles(component, name, width, true)), `${width} px, enlarged`).toBe(false);
		// A wide window keeps the lines as designed, so that this finds what it looks for.
		expect(cut(styles(component, name, 1280))).toBe(true);
	});

	it('WebKit un-cuts it too on a page zoomed in place: it keeps the clamp of a box that had one', () => {
		expect(styles('ui/BookingCard.svelte', '.title', 195)['-webkit-line-clamp']).toBe('none');
	});
});

it('the room of an exam goes under its time where both do not fit a line', () => {
	expect(styles('ui/Card.svelte', '.footer', 320)['flex-wrap']).toBe('wrap');
	expect(styles('ui/Card.svelte', '.footer', 390)['flex-wrap']).toBeUndefined();
	expect(styles('ui/BookingCard.svelte', '.when', 195)).toMatchObject({
		flex: '0 1 auto',
		'white-space': 'normal'
	});
});

describe('the status goes under a name whose longest word does not fit beside it ("Programmazione", 360 px)', () => {
	const card = 'ui/BookingCard.svelte';

	it.each([320, 360, 389, 390, 393, 402, 430, 768, 1280])('%i px', (width) => {
		for (const large of [false, true]) {
			expect(styles(card, '.main', width, large)['flex-wrap']).toBe('wrap');
			const text = styles(card, '.text', width, large);
			expect(text).toMatchObject({
				display: 'flex',
				'flex-direction': 'column',
				'max-inline-size': '100%'
			});
			// Its least width is its longest word's, unless something sets one.
			expect(text['min-inline-size'] ?? 'auto').toBe('auto');
			expect(text).not.toHaveProperty('overflow');
		}
	});

	it('but not under a long subtitle that keeps to one line: its length does not count', () => {
		for (const width of [320, 360, 389, 390, 393, 402, 430, 768, 1280])
			for (const large of [false, true]) {
				const subtitle = styles(card, '.subtitle', width, large);
				expect(subtitle['inline-size']).toBe(subtitle['white-space'] === 'nowrap' ? '0' : 'auto');
				expect(subtitle['min-inline-size']).toBe('100%');
			}
	});
});

it('the name of a course has a line of its own on a zoomed page, not a letter beside its star', () => {
	const card = 'features/elearning/components/CourseCard.svelte';
	for (const width of [195, 319])
		expect(styles(card, '.titles', width)['grid-area']).toBe('2 / 1 / 3 / -1');
	expect(styles(card, '.titles', 320)).not.toHaveProperty('grid-area');
});
