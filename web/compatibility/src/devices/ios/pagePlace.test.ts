// The page found on an iOS screen by its marks (IosDevice.pagePlace, the real one): the page and the simulator
// stood in for, with a screen that lags what the page has drawn by a number of pictures.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { Viewport } from '../../page/contract.ts';
import { drawnPicture, viewportLook } from '../../suite/drawn.ts';
import type { Device } from '../device.ts';
import { IosDevice } from './device.ts';

const SCALE = 3;
const [W, H] = [390, 700];
const viewport = { innerWidth: W, innerHeight: H, devicePixelRatio: SCALE, visual: { offsetLeft: 0, offsetTop: 0, width: W, height: H, scale: 1 }, scrollX: 0, scrollY: 0 } as unknown as Viewport;
const at = [1, 2, 3].map((i) => ({ x: 18, y: (H * i) / 4 }));
const COLOURS = [
	[255, 0, 165],
	[0, 255, 109],
	[70, 0, 255]
];

/** A white screen, with the three marks where `placeMarks` draws them where `marks`; the page's text never drawn. */
function screen(marks: boolean) {
	const p = new PNG({ width: W * SCALE, height: H * SCALE });
	p.data.fill(255);
	if (marks)
		at.forEach((m, i) => {
			for (let y = (m.y - 6) * SCALE; y < (m.y + 6) * SCALE; y++) for (let x = (m.x - 6) * SCALE; x < (m.x + 6) * SCALE; x++) p.data.set([...COLOURS[i], 255], (y * W * SCALE + x) * 4);
		});
	return PNG.sync.write(p);
}

/** The real pagePlace, its device's calls stood in for: its screen `lag` pictures behind the page. */
function device(lag: number): Device {
	let marks = false;
	const shown: boolean[] = [];
	const frame = async () => {
		shown.push(marks);
		return { png: screen(shown[Math.max(0, shown.length - 1 - lag)]), scale: SCALE, size: { width: W * SCALE, height: H * SCALE } };
	};
	// Three short lines where the marks stand: a mark left on the screen would count as their letters.
	const boxes = at.map((m, i) => ({ text: 'riga ' + i, left: 16, top: m.y - 9, width: 90, height: 18, main: true }));
	const d = Object.create(IosDevice.prototype) as IosDevice;
	Object.assign(d, {
		token: { abandoned: false, check: () => {} },
		guard: (_: string, work: () => unknown) => work(),
		viewport: async () => viewport,
		frame,
		screenPoints: async () => ({ frame: await frame(), bars: { top: 0, bottom: 0 } }),
		call: async (name: string) => {
			if (name === 'placeMarks') return (marks = true), at;
			if (name === 'erase') return void (marks = false);
			return { boxes, viewport, below: 0, covered: [], fonts: { status: 'loaded', failed: 0 }, leftOut: { closed: 0, clipped: 0 } };
		}
	});
	return d as unknown as Device;
}

test('a blank page stays red however far the screen lags: an earlier look\u2019s marks left on it are no letters', async () => {
	for (const lag of [0, 1, 4, 5, 6, 7]) {
		await assert.rejects(
			drawnPicture('p', () => viewportLook(device(lag), false)),
			/the browser drew no text at all on the page|the page could not be found on the screen/,
			`the screen ${lag} pictures behind`
		);
	}
});
