/**
 * The soft lobed outline behind a beacon: a port of the phone app's cookie shapes. A beacon has the
 * same number of lobes in both apps, because both work it out from its id.
 */
export interface Halo {
	lobes: number;
	dip: number;
	turn: number;
}

const SIX: Halo = { lobes: 6, dip: 0.2, turn: Math.PI / 2 };
const EIGHT: Halo = { lobes: 8, dip: 0.16, turn: 0.35 };
/** What every halo melts into in the details. */
export const TWELVE: Halo = { lobes: 12, dip: 0.1, turn: 0 };

/** Java's String.hashCode, which the phone app chooses by. */
export function javaHash(text: string): number {
	let h = 0;
	for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
	return h;
}

export const haloOf = (id: string): Halo => (javaHash(id) % 2 === 0 ? SIX : EIGHT);

/** How far the outline is from the middle in direction `a`, as a fraction of its half size. */
export const radiusAt = ({ lobes, dip, turn }: Halo, a: number): number =>
	1 - (dip * (1 - Math.cos(lobes * (a - turn)))) / 2;

/** How much of its box a halo fills: less in a list, where the case sticks out of it. */
export const haloShare = (t: number) => 0.86 + 0.14 * t;

const SAMPLES = 144;

/** The outline as an SVG path around 0, 0, melted `t` of the way into the details' one. */
export function haloPath(halo: Halo, radius: number, t = 0): string {
	let d = '';
	for (let i = 0; i < SAMPLES; i++) {
		const a = (i / SAMPLES) * 2 * Math.PI;
		const own = radiusAt(halo, a);
		const r = radius * (own + (radiusAt(TWELVE, a) - own) * t);
		d += `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
	}
	return `${d}Z`;
}
