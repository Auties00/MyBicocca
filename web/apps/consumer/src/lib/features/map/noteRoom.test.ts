import { expect, it } from 'vitest';
import { noteRoom } from './noteRoom.ts';

const tablet = { panels: 368, collapsed: false, least: 200 };

it('gives the note what the panel and its fold button leave of an upright tablet', () => {
	// The button ends 412 px into the map: 8 px after it to 16 px before the edge.
	expect(noteRoom({ ...tablet, width: 740 })).toBe(740 - 412 - 8 - 16);
});

it('sends it above the panel where too little is left, sooner with larger text', () => {
	expect(noteRoom({ ...tablet, width: 620 })).toBeUndefined();
	expect(noteRoom({ ...tablet, width: 740, least: 325 })).toBeUndefined();
});

it('gives it the width of the map once the panel is folded away', () => {
	expect(noteRoom({ ...tablet, width: 620, collapsed: true })).toBe(620 - 28 - 8 - 16);
});
