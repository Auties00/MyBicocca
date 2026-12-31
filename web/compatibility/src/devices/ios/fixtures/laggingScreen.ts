// The real IosDevice.pagePlace, the page and the simulator stood in for, with a screen that lags what the page has
// drawn by a number of pictures.
import { PNG } from 'pngjs';
import type { Viewport } from '../../../page/contract.ts';
import type { Device } from '../../device.ts';
import { IosDevice } from '../device.ts';

const SCALE = 3;
const [W, H] = [390, 700];
const viewport = { innerWidth: W, innerHeight: H, devicePixelRatio: SCALE, visual: { offsetLeft: 0, offsetTop: 0, width: W, height: H, scale: 1 }, scrollX: 0, scrollY: 0 } as unknown as Viewport;
const at = [1, 2, 3].map((i) => ({ x: 18, y: (H * i) / 4 }));
const COLOURS = [
	[255, 0, 165],
	[0, 255, 109],
	[70, 0, 255]
];

/** The four screens there are: each is packed once, which most of this file's time went into. */
const screens = new Map<string, Buffer>();

/** A white screen, with the three marks where `placeMarks` draws them where `marks`; the page's text only where `text`. */
function screen(marks: boolean, text = false): Buffer {
	const known = screens.get(`${marks} ${text}`);
	if (known) return Buffer.from(known);
	const p = new PNG({ width: W * SCALE, height: H * SCALE });
	p.data.fill(255);
	if (marks)
		at.forEach((m, i) => {
			for (let y = (m.y - 6) * SCALE; y < (m.y + 6) * SCALE; y++) for (let x = (m.x - 6) * SCALE; x < (m.x + 6) * SCALE; x++) p.data.set([...COLOURS[i], 255], (y * W * SCALE + x) * 4);
		});
	if (text)
		for (const m of at) for (let y = (m.y - 6) * SCALE; y < (m.y + 6) * SCALE; y++) for (let x = 40 * SCALE; x < 100 * SCALE; x++) if (x % 18 < 6) p.data.set([20, 20, 20, 255], (y * W * SCALE + x) * 4);
	const png = PNG.sync.write(p);
	screens.set(`${marks} ${text}`, png);
	return Buffer.from(png);
}

/**
 * The real pagePlace, its device's calls stood in for: its screen `lag` pictures behind the page. `drawn`: whether the
 * page's text is, after that many pictures and whether marks were ever drawn. `erases`: whether taking the marks away does.
 */
export function device(lag: number, drawn: (pictures: number, marked: boolean) => boolean = () => false, placed: number[] = [], erases = true): Device {
	let marks = false;
	let marked = false;
	const shown: boolean[] = [];
	const frame = async () => {
		shown.push(marks);
		return { png: screen(shown[Math.max(0, shown.length - 1 - lag)], drawn(shown.length, marked)), scale: SCALE, size: { width: W * SCALE, height: H * SCALE } };
	};
	// Three short lines where the marks stand: a mark left on the screen would count as their letters.
	const boxes = at.map((m, i) => ({ text: 'riga ' + i, left: 16, top: m.y - 9, width: 90, height: 18, main: true }));
	const d = Object.create(IosDevice.prototype) as IosDevice;
	Object.assign(d, {
		token: { abandoned: false, check: () => {} },
		guard: (_: string, work: () => unknown) => work(),
		viewport: async () => viewport,
		doc: async () => ({ url: 'http://127.0.0.1/p', token: 'd1', ready: 'complete' }),
		frame,
		screenPoints: async () => ({ frame: await frame(), bars: { top: 0, bottom: 0 } }),
		call: async (name: string) => {
			if (name === 'placeMarks') return placed.push(shown.length), (marks = marked = true), at;
			if (name === 'erase') return void (marks &&= !erases);
			return { boxes, viewport, below: 0, covered: [], fonts: { status: 'loaded', failed: 0 }, leftOut: { closed: 0, untilFound: 0, clipped: 0 } };
		}
	});
	return d as unknown as Device;
}
