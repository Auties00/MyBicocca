/** How the beacon is turned and framed: a port of the phone app's BeaconRenderSpec. */
export interface Pose {
	pitch: number;
	yaw: number;
	roll: number;
}

/** Upright and seen from the front, as in lists and on the map. */
export const UPRIGHT: Pose = { pitch: 0, yaw: 0, roll: 0 };
/** Lying three quarters turned, as in the details. */
export const THREE_QUARTER: Pose = { pitch: -58, yaw: -12, roll: 56 };

const CAMERA_MM = 250;
const NEAR = 50;
const FAR = 450;
/** Half the size of the case. */
const REACH = [16.2, 37.5, 7.3] as const;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const poseAt = (t: number): Pose => ({
	pitch: mix(UPRIGHT.pitch, THREE_QUARTER.pitch, t),
	yaw: mix(UPRIGHT.yaw, THREE_QUARTER.yaw, t),
	roll: mix(UPRIGHT.roll, THREE_QUARTER.roll, t)
});

/** Row by row: turned by roll, then pitch, then yaw. */
export function rotation({ pitch, yaw, roll }: Pose): number[] {
	const [cx, sx, cy, sy, cz, sz] = [pitch, yaw, roll].flatMap((deg) => {
		const a = (deg * Math.PI) / 180;
		return [Math.cos(a), Math.sin(a)];
	});
	return [
		cy * cz + sy * sx * sz,
		-cy * sz + sy * sx * cz,
		sy * cx,
		cx * sz,
		cx * cz,
		-sx,
		-sy * cz + cy * sx * sz,
		sy * sz + cy * sx * cz,
		cy * cx
	];
}

export interface Framing {
	/** Of a point at the case's middle. */
	pxPerMm: number;
	/** How far the picture's middle is from the case's middle. */
	x: number;
	y: number;
}

/** Fits the turned case in a square of `size` pixels. */
export function fit(turn: readonly number[], size: number): Framing {
	let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
	for (let corner = 0; corner < 8; corner++) {
		const [x, y, z] = REACH.map((r, axis) => (corner & (1 << axis) ? r : -r));
		const depth = turn[6] * x + turn[7] * y + turn[8] * z;
		const k = CAMERA_MM / Math.max(CAMERA_MM - depth, 30);
		const px = (turn[0] * x + turn[1] * y + turn[2] * z) * k;
		const py = -(turn[3] * x + turn[4] * y + turn[5] * z) * k;
		[x0, x1, y0, y1] = [Math.min(x0, px), Math.max(x1, px), Math.min(y0, py), Math.max(y1, py)];
	}
	const pxPerMm = Math.min((size * 0.9) / (x1 - x0), (size * 0.88) / (y1 - y0));
	return { pxPerMm, x: ((x0 + x1) / 2) * pxPerMm, y: ((y0 + y1) / 2) * pxPerMm };
}

/**
 * The framing on the way from upright to three quarters. The case's scale goes straight from one end
 * to the other: fitting each pose in between on its own would make it seem to zoom while it turns.
 */
export function framingAt(t: number, size: number): Framing {
	const own = fit(rotation(poseAt(t)), size);
	const ends = [UPRIGHT, THREE_QUARTER].map((pose) => fit(rotation(pose), size).pxPerMm);
	const zoom = mix(ends[0], ends[1], t) / own.pxPerMm;
	return { pxPerMm: own.pxPerMm * zoom, x: own.x * zoom, y: own.y * zoom };
}

/** Column by column, as WebGL takes them. */
export function matrices(t: number, size: number): { model: number[]; view: number[] } {
	const m = rotation(poseAt(t));
	const { pxPerMm, x, y } = framingAt(t, size);
	const scale = (2 * pxPerMm * CAMERA_MM) / size;
	const [ox, oy] = [(2 * x) / size, (2 * y) / size];
	const a = (FAR + NEAR) / (FAR - NEAR);
	const b = (2 * FAR * NEAR) / (FAR - NEAR);
	return {
		model: [m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, 0, 0, 0, 1],
		view: [
			...[scale, 0, 0, 0],
			...[0, scale, 0, 0],
			...[ox, -oy, -a, -1],
			...[-ox * CAMERA_MM, oy * CAMERA_MM, a * CAMERA_MM - b, CAMERA_MM]
		]
	};
}

export const EYE = [0, 0, CAMERA_MM] as const;

/** How much closer the front of the case looks than its middle when it stands upright. */
export const frontScale = (z: number) => CAMERA_MM / (CAMERA_MM - z);
