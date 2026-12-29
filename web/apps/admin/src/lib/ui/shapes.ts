/**
 * Some of Material's own shapes, from Compose's MaterialShapes: those that still look apart when they
 * are small, and that can turn without wobbling.
 */
type Corner = [x: number, y: number, rounding?: number];

/** Repeats corners given on a unit square around its middle, which ends up at 0, 0. */
function around(corners: Corner[], times: number, mirrored = false): Corner[] {
	const polar = corners.map(([x, y, r]) => ({
		a: Math.atan2(y - 0.5, x - 0.5),
		d: Math.hypot(x - 0.5, y - 0.5),
		r
	}));
	const step = (2 * Math.PI) / (mirrored ? 2 * times : times);
	return Array.from({ length: mirrored ? 2 * times : times }, (_, i) => {
		const back = mirrored && i % 2 === 1;
		// The corner on the mirror's line is already there.
		const these = back ? polar.slice(1).reverse() : polar;
		return these.map(({ a, d, r }): Corner => {
			const at = i * step + (back ? step - a + 2 * polar[0].a : a);
			return [d * Math.cos(at), d * Math.sin(at), r];
		});
	}).flat();
}

const star = (points: number, inner: number, rounding: number): Corner[] =>
	Array.from({ length: 2 * points }, (_, i) => {
		const [a, d] = [(i * Math.PI) / points, i % 2 ? inner : 1];
		return [d * Math.sin(a), -d * Math.cos(a), rounding];
	});

/** The path of a polygon with rounded corners, reaching 50 from its middle at 0, 0. */
function outline(corners: Corner[]): string {
	const n = corners.length;
	const bends = corners.map(([x, y, r = 0], i) => {
		const towards = ([tx, ty]: Corner) => {
			const length = Math.hypot(tx - x, ty - y);
			return { x: (tx - x) / length, y: (ty - y) / length, length };
		};
		const [back, on] = [towards(corners.at(i - 1)!), towards(corners[(i + 1) % n])];
		const sin = on.x * back.y - on.y * back.x;
		const half = Math.acos(back.x * on.x + back.y * on.y) / 2;
		return { x, y, r, back, on, half, sweep: sin > 0 ? 1 : 0, cut: r / Math.tan(half) };
	});
	/** Neighbours that want more of the edge between them than there is get their share of it. */
	const shares = bends.map(({ cut, on }, i) => {
		const wanted = cut + bends[(i + 1) % n].cut;
		return wanted > on.length ? on.length / wanted : 1;
	});
	const round = bends.map((b, i) => {
		const share = Math.min(shares.at(i - 1)!, shares[i]);
		const [r, cut] = [b.r * share, b.cut * share];
		const mid = { x: b.back.x + b.on.x, y: b.back.y + b.on.y };
		const k = r / Math.sin(b.half) / Math.hypot(mid.x, mid.y);
		const centre = Math.hypot(b.x + mid.x * k, b.y + mid.y * k);
		// The corners of its dents don't stick out.
		return { ...b, r, cut, reach: centre < Math.hypot(b.x, b.y) ? centre + r : 0 };
	});
	const scale = 50 / Math.max(...round.map((b) => b.reach));
	const at = (...v: number[]) => v.map((c) => (c * scale).toFixed(2)).join(' ');
	const parts = round.map(({ x, y, r, cut, back, on, sweep }, i) => {
		const start = `${i ? 'L' : 'M'}${at(x + back.x * cut, y + back.y * cut)}`;
		return r ? `${start}A${at(r, r)} 0 0 ${sweep} ${at(x + on.x * cut, y + on.y * cut)}` : start;
	});
	return `${parts.join('')}Z`;
}

/** Neighbours look very different, because phones called A1, A2 and A3 get neighbours. */
export const SHAPES = {
	cookie4: outline(
		around(
			[
				[1.237, 1.236, 0.258],
				[0.5, 0.918, 0.233]
			],
			4
		)
	),
	softBurst: outline(
		around(
			[
				[0.193, 0.277, 0.053],
				[0.176, 0.055, 0.053]
			],
			10
		)
	),
	cookie9: outline(star(9, 0.8, 0.5)),
	pentagon: outline(around([[0.5, -0.009, 0.17]], 5)),
	flower: outline(
		around(
			[
				[0.37, 0.187],
				[0.416, 0.049, 0.381],
				[0.479, 0.001, 0.095]
			],
			8,
			true
		)
	),
	clover4: outline(
		around(
			[
				[0.5, 0.074],
				[0.725, -0.099, 0.476]
			],
			4,
			true
		)
	),
	sunny: outline(star(8, 0.8, 0.15)),
	clover8: outline(
		around(
			[
				[0.5, 0.036],
				[0.758, -0.101, 0.209]
			],
			8
		)
	),
	puffyDiamond: outline(
		around(
			[
				[0.87, 0.13, 0.146],
				[0.818, 0.357],
				[1, 0.332, 0.853]
			],
			4,
			true
		)
	),
	verySunny: outline(
		around(
			[
				[0.5, 1.08, 0.085],
				[0.358, 0.843, 0.085]
			],
			8
		)
	),
	cookie6: outline(
		around(
			[
				[0.723, 0.884, 0.394],
				[0.5, 1.099, 0.398]
			],
			6
		)
	)
} as const;

type ShapeName = keyof typeof SHAPES;
const NAMES = Object.keys(SHAPES) as ShapeName[];
const given = new Map<string, ShapeName>();

/**
 * The shape of a phone or computer, by its name: the same one wherever it shows up, and another one
 * than those met before it, for as long as there are any left.
 */
export function shapeOf(name: string): ShapeName {
	const key = name
		.toLowerCase()
		.replace(/^phone\s+(?=\S)/, '')
		.trim();
	const known = given.get(key);
	if (known) return known;
	let hash = 0;
	for (const c of key) hash = (Math.imul(hash, 31) + c.codePointAt(0)!) >>> 0;
	const taken = new Set(given.values());
	const order = NAMES.map((_, i) => NAMES[(hash + i) % NAMES.length]);
	const shape = order.find((s) => !taken.has(s)) ?? order[0];
	given.set(key, shape);
	return shape;
}
