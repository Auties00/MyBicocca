/** Material's "Sunny" shape: a star of eight points, with every corner rounded. */
const STEP = Math.PI / 8;
const INNER = 0.8;
const ROUNDING = 0.15;
const ARC = 7;

interface Point {
	x: number;
	y: number;
}

/** Its outline around 0, 0, counterclockwise, with the points on the unit circle. */
export function sunOutline(): Point[] {
	/** Between an edge and the line from the middle through the point it leads to. */
	const half = Math.atan2(INNER * Math.sin(STEP), 1 - INNER * Math.cos(STEP));
	const outer = { middle: 1 - ROUNDING / Math.sin(half), span: Math.PI / 2 - half };
	const inner = {
		middle: INNER + ROUNDING / Math.sin(half + STEP),
		span: Math.PI / 2 - half - STEP
	};
	const reach = outer.middle + ROUNDING;
	const arc = (at: number, middle: number, from: number, to: number): Point[] =>
		Array.from({ length: ARC }, (_, i) => {
			const a = from + ((to - from) * i) / (ARC - 1);
			return {
				x: (middle * Math.cos(at) + ROUNDING * Math.cos(a)) / reach,
				y: (middle * Math.sin(at) + ROUNDING * Math.sin(a)) / reach
			};
		});
	return Array.from({ length: 8 }, (_, i) => {
		const a = 2 * i * STEP;
		const back = a + STEP + Math.PI;
		return [
			...arc(a, outer.middle, a - outer.span, a + outer.span),
			...arc(a + STEP, inner.middle, back + inner.span, back - inner.span)
		];
	}).flat();
}

const polygon = (points: Point[]) =>
	`polygon(${points.map((p) => `${(50 + 50 * p.x).toFixed(2)}% ${(50 + 50 * p.y).toFixed(2)}%`).join(', ')})`;

const outline = sunOutline();

/** Clip paths that turn into each other: every corner of the circle has its own on the sun. */
export const SUN = polygon(outline);
export const CIRCLE = polygon(
	outline.map(({ x, y }) => ({ x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) }))
);
