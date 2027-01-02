import { expect, it } from 'vitest';
import { campus } from './catalog.ts';
import { clearOfTop, framingRoom, pinDrop, reach } from './framing.ts';

/* What MapView counts as covered beside its panel: 368 px wide, on the smallest windows down to 300. */
const besidePanel = { top: 24, right: 72, bottom: 24, left: 408 };
const panel = (map: number) => Math.max(300, Math.min(368, map - 260));
const width = (map: number) => {
	const room = framingRoom(
		{ width: map, height: 900 },
		{ ...besidePanel, left: panel(map) + 40 },
		44
	);
	return room && map - room.left - room.right;
};

it('frames the pins with 40 px of air where there is room', () => {
	expect(width(1200)).toBe(1200 - 408 - 72 - 80);
	expect(
		framingRoom({ width: 390, height: 700 }, { top: 60, right: 12, bottom: 200, left: 12 }, 44)
	).toEqual({ top: 112, right: 52, bottom: 224, left: 52 });
});

it('beside the panel of a small window gives the map to the pins, not to the air', () => {
	// A tablet upright (768 px, less the shell's 80), and the narrowest window with a panel.
	expect(width(688)).toBeGreaterThanOrEqual(160);
	expect(width(520)).toBeGreaterThanOrEqual(120);
	// Half a pin, 44 px wide, stays clear of the panel and of the edge.
	expect(framingRoom({ width: 520, height: 900 }, besidePanel, 44)?.left).toBe(408 + 22);
	// Two pins' heads and a gap at the least.
	for (let map = 520; map < 1400; map++) expect(width(map)).toBeGreaterThanOrEqual(110);
});

it('frames nothing while the edges cover the whole map', () => {
	expect(framingRoom({ width: 400, height: 900 }, besidePanel, 44)).toBeUndefined();
	expect(framingRoom({ width: 900, height: 60 }, besidePanel, 44)).toBeUndefined();
});

it('centres the chosen pin by its head, and keeps it out of a note where little of the map is left', () => {
	const drop = (free: number) =>
		pinDrop(100 + free + 60, { top: 100, right: 0, bottom: 60, left: 0 }, 64);
	const head = (free: number) => free / 2 + drop(free) - 64;
	expect(drop(400)).toBe(20);
	expect(drop(88)).toBe(20);
	// 320 px wide at doubled text, the tiles missing: 10 px of the head were under the note.
	expect(head(62)).toBe(0);
	// Never further down than the sheet's edge, 12 px under what counts as covered.
	expect(drop(30)).toBe(15 + 12);
	expect(drop(0)).toBe(20);
});

it('the map moves past its drawn area by what covers it there, and no further', () => {
	const pixel = 360 / (512 * 2 ** 14);
	const [[west], [east]] = reach(campus.bounds, besidePanel, 14);
	expect((campus.bounds[0][0] - west) / pixel).toBeCloseTo(408, 3);
	expect((east - campus.bounds[1][0]) / pixel).toBeCloseTo(72, 3);
	const open = reach(campus.bounds, { top: 0, right: 0, bottom: 0, left: 0 }, 14);
	expect(open).toEqual(campus.bounds);
});

it('brings crowded heads down from under the bar, and no point under the sheet', () => {
	const map = { width: 360, height: 700 };
	const covered = { top: 68, right: 12, bottom: 300, left: 12 };
	const room = framingRoom(map, covered, 44)!;
	const points = [
		{ longitude: 9.21, latitude: 45.51 },
		{ longitude: 9.21, latitude: 45.52 }
	];
	const down = (zoom: number, rise: number) =>
		clearOfTop(points, zoom, map, covered, room, (at) => at.map(({ y }) => y - rise));
	/* So far out that both points are one, in the middle of the room: 248 px down, 152 px above the sheet. */
	expect(down(0, 100)).toBe(0);
	expect(down(0, 200)).toBeCloseTo(20, 0);
	expect(down(0, 1000)).toBeCloseTo(152, 0);
	/* 0.01° of latitude is 73 px at zoom 12.35: half of it above the middle, and half below. */
	expect(down(12.35, 200)).toBeGreaterThan(40);
	expect(down(12.35, 1000)).toBeLessThan(130);
});
