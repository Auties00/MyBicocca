import type { Insets } from './view.svelte.ts';

/** The air the camera leaves beside the pins, and the least of it, half a pin, where there is little map to see. */
const AIR = 40;
const LEAST_AIR = 22;
/** The map's width up to which it goes to the pins rather than to the air beside them. */
const NARROW = 240;
/** Less than this beside the panel, and the pins take the width of the buttons' column as well. */
const SCARCE = 160;
/** What stays clear of the map's edge where even the buttons' column is needed for the pins. */
const EDGE = 12;

/**
 * Where the camera puts a set of pins: inside what covers the map, with air around, and room above
 * each point for the pin standing on it. Beside a panel on a small window the air goes first, then
 * the column of the map's buttons, which are only in its corner. Nothing where no map is left to see.
 */
export function framingRoom(
	map: { width: number; height: number },
	covered: Insets,
	pinHeight: number
): Insets | undefined {
	const beside = map.width - covered.left - covered.right;
	const air = Math.max(LEAST_AIR, Math.min(AIR, (beside - NARROW) / 2));
	const right = beside >= SCARCE ? covered.right : Math.min(covered.right, EDGE);
	const room = {
		top: covered.top + pinHeight + 8,
		right: right + air,
		bottom: covered.bottom + 24,
		left: covered.left + air
	};
	const fits = room.left + room.right < map.width && room.top + room.bottom < map.height;
	return fits ? room : undefined;
}

/**
 * How far down a set of pins goes from the middle of its room, in px. Crowded heads rise above their
 * points to stand apart (spreadHeads), on a small map under the bar at its top: as far down as that, but
 * with no point below what stays uncovered.
 */
export function clearOfTop(
	points: readonly { longitude: number; latitude: number }[],
	zoom: number,
	map: { width: number; height: number },
	covered: Insets,
	room: Insets,
	headsOn: (points: { x: number; y: number }[]) => number[]
): number {
	const scale = 512 * 2 ** zoom;
	const north = points.map(({ latitude }) => Math.asinh(Math.tan((latitude * Math.PI) / 180)));
	const at = points.map(({ longitude }, i) => ({
		x: (longitude / 360) * scale,
		y: (-north[i] / (2 * Math.PI)) * scale
	}));
	const shift = (axis: 'x' | 'y', middle: number) => {
		const all = at.map((point) => point[axis]);
		return middle - (Math.min(...all) + Math.max(...all)) / 2;
	};
	const dx = shift('x', (room.left + map.width - room.right) / 2);
	const dy = shift('y', (room.top + map.height - room.bottom) / 2);
	const tips = at.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
	const over = covered.top - Math.min(...headsOn(tips));
	const under = map.height - covered.bottom - Math.max(...tips.map(({ y }) => y));
	return Math.max(0, Math.min(over, under));
}

/** Below the middle of the uncovered map: the chosen pin's head is centred, not its tip. */
const HEAD = 20;
/** What the covered edges count beside what stands there: as far as a tip may go into them. */
const GAP = 12;

/**
 * How far under the middle of the uncovered map the chosen building's point goes. Where that part is
 * hardly higher than the pin, a long note over the map and a raised sheet, the pin moves down out of
 * the note, as far as the sheet lets it.
 */
export function pinDrop(height: number, covered: Insets, pinHeight: number): number {
	const half = (height - covered.top - covered.bottom) / 2;
	return Math.max(HEAD, Math.min(pinHeight - half, half + GAP));
}

type Bounds = [[west: number, south: number], [east: number, north: number]];

/**
 * How far the map may be moved: to the drawn area's edges, and past them by what covers the map
 * there. Held to the area itself, a map beside a wide panel could not bring the campus, which is
 * near the area's western edge, out from behind it.
 */
export function reach(
	[[west, south], [east, north]]: Bounds,
	covered: Insets,
	zoom: number
): Bounds {
	const lng = 360 / (512 * 2 ** zoom);
	const lat = lng * Math.cos((((south + north) / 2) * Math.PI) / 180);
	return [
		[west - covered.left * lng, south - covered.bottom * lat],
		[east + covered.right * lng, north + covered.top * lat]
	];
}
