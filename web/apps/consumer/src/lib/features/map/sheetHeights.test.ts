import { expect, it } from 'vitest';
import { headCrowds, sheetHeights, sheetPlaces, sheetStand } from './sheetHeights.ts';

const phone = { height: 664, top: 56, head: 105, tabZone: 82 };
/** A tablet's window of 209 px, the bars pinned. */
const low = { height: 209, top: 64, head: 105, tabZone: 82 };

it('has three places on a phone, and stands where it was put', () => {
	const heights = sheetHeights(phone);
	expect(heights).toEqual({ peek: 211, half: 365, full: 600 });
	for (const detent of ['peek', 'half', 'full'] as const)
		expect(sheetStand(heights, detent)).toBe(detent);
	expect(sheetPlaces(heights)).toEqual(['peek', 'half', 'full']);
	expect(headCrowds(phone, 72)).toBe(false);
});

it('counts as raised where it cannot stand lower', () => {
	const heights = sheetHeights(low);
	expect(heights).toEqual({ peek: 137, half: 137, full: 137 });
	expect(sheetStand(heights, 'peek')).toBe('full');
	expect(sheetPlaces(heights)).toEqual(['peek']);
	expect(headCrowds(low, 72)).toBe(true);
});

it('keeps its lower place where only the upper two are one', () => {
	const heights = sheetHeights({ ...phone, height: 340 });
	expect(heights).toEqual({ peek: 211, half: 276, full: 276 });
	expect(sheetStand(heights, 'peek')).toBe('peek');
	expect(sheetStand(heights, 'half')).toBe('full');
	expect(sheetPlaces(heights)).toEqual(['peek', 'half']);
});

it('lets the head scroll with the list from less than the least on', () => {
	const at = (list: number) => ({ ...phone, height: 211 + 64 + list });
	expect(headCrowds(at(72), 72)).toBe(false);
	expect(headCrowds(at(71), 72)).toBe(true);
});

it('says nothing before the map has its height', () => {
	const unread = { ...phone, height: 0 };
	expect(sheetStand(sheetHeights(unread), 'peek')).toBe('peek');
	expect(headCrowds(unread, 72)).toBe(false);
});
