import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseMacMode, macModesText, macNeed, MacDisplay } from './macDisplay.ts';

const size = (text: string) => {
	const [width, height] = text.split('x').map(Number);
	return { width, height };
};
const mode = (points: string, pixels = points, usable = true) => ({ points: size(points), pixels: size(pixels), refresh: 60, usable });
/** As scripts/display.swift says it. */
const SAID = {
	modes: [mode('1024x768'), mode('1024x768', '2048x1536'), mode('1280x1024'), mode('1440x900'), mode('1600x1200'), mode('1920x1080'), mode('640x480', '640x480', false)],
	current: mode('1024x768')
};

describe("a Mac's display", () => {
	it('takes the modes, the current one and what setting one did', () => {
		const d = MacDisplay.parse({ ...SAID, set: 0 });
		assert.deepEqual(d, { ...SAID, set: 0 });
		assert.match(macModesText(d.modes), /^640×480 \(640×480 pixels, not for the desktop\), 1024×768/);
		// Swift leaves out what it has no value for.
		assert.deepEqual(MacDisplay.parse({ modes: [] }), { modes: [] });
	});

	it('picks the smallest usable mode that holds a phone viewport and the 1280×800 window, or none', () => {
		const need = macNeed();
		// 844 tall below Safari's or Edge's bars, the menu bar and the Dock: more than 900.
		assert.ok(need.height > 900 && need.width >= 1280, JSON.stringify(need));
		const { modes } = MacDisplay.parse(SAID);
		assert.deepEqual(chooseMacMode(modes, need)?.points, { width: 1600, height: 1200 });
		assert.equal(chooseMacMode(modes.slice(0, 4), need), undefined);
		// A mode not for the desktop is never taken, however large.
		assert.equal(chooseMacMode([mode('3000x2000', '3000x2000', false)], need), undefined);
	});
});
