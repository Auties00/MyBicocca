import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import { locate, swipe } from './input.ts';
import { BrowserSettings } from './settings.ts';

/** A 1280×960 still of the window with the control's three markers centred at (x, y), 10×6 each. */
function still(x: number, y: number) {
	const png = new PNG({ width: 1280, height: 960 });
	png.data.fill(245);
	MARKERS.forEach((hex, i) => {
		const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
		for (let py = y + (i - 1) * 20 - 3; py < y + (i - 1) * 20 + 3; py++)
			for (let px = x - 5; px < x + 5; px++) png.data.set([r, g, b, 255], 4 * (py * 1280 + px));
	});
	return PNG.sync.write(png);
}

/** A window whose page really starts 57 at the left (a sidebar there only) and 119 at the top. */
function window(bars = { left: 31, top: 88 }) {
	const actions: unknown[] = [];
	const settings = new BrowserSettings('chromium', undefined, undefined, 1);
	const w = {
		engine: 'chromium' as const,
		headless: false,
		scale: 1,
		isWindowOfOwner: false,
		viewport: { width: 390, height: 844 },
		settings,
		viewportOffset: bars,
		on: async () =>
			({ performActions: async (a: unknown[]) => actions.push(...a), releaseActions: async () => {} }) as never,
		callPage: async (name: string) =>
			name === 'seek'
				? 'found'
				: name === 'target'
					? { rect: { x: 100, y: 300, width: 40, height: 40 }, viewport: { devicePixelRatio: 1 } }
					: undefined,
		snapshotWindows: async () => {},
		screenshot: async () => still(57 + 120, 119 + 320)
	};
	return { w, actions };
}

const moves = (actions: unknown[]) =>
	(actions[0] as { actions: { type: string; x?: number; y?: number }[] }).actions
		.filter((a) => a.type === 'pointerMove')
		.map((a) => [a.x, a.y]);

describe('a swipe in screen pixels on a window', () => {
	it('is refused until a control found by its markers told where the page is', async () => {
		const { w } = window();
		await assert.rejects(swipe(w as never, { x: 300, y: 700 }, { x: 300, y: 400 }, 300), /only a control found by its markers tells exactly/);
	});

	it('goes where the page is, not where the bars formula puts it beside a side panel', async () => {
		const { w, actions } = window();
		// The formula says 31 and 88; the markers are found 26 and 31 pixels further.
		assert.deepEqual(await locate(w as never, { css: 'button' }), { x: 177, y: 439 });
		await swipe(w as never, { x: 257, y: 819 }, { x: 257, y: 519 }, 300);
		assert.deepEqual(moves(actions), [
			[200, 700],
			[200, 400]
		]);
	});

	it('is refused again once the bars were measured again (the window sized for another viewport)', async () => {
		const { w } = window();
		await locate(w as never, { css: 'button' });
		w.viewportOffset = { left: 31, top: 121 };
		await assert.rejects(swipe(w as never, { x: 300, y: 700 }, { x: 300, y: 400 }, 300), /none was/);
	});
});
