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
