import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseMacMode, macModesText, macNeed, parseMacDisplay } from './macDisplay.ts';

const OUT = `mode 1024x768 1024x768 60.0 1
mode 1024x768 2048x1536 60.0 1
mode 1280x1024 1280x1024 60.0 1
mode 1440x900 1440x900 60.0 1
mode 1600x1200 1600x1200 60.0 1
mode 1920x1080 1920x1080 60.0 1
mode 640x480 640x480 60.0 0
current 1024x768 1024x768
`;

describe("a Mac's display", () => {
	it('reads the modes, the current one and what setting one did', () => {
		const d = parseMacDisplay(OUT + 'set 0\nafter 1600x1200 1600x1200\n');
		assert.equal(d.modes.length, 7);
		assert.deepEqual(d.current, { points: { width: 1024, height: 768 }, pixels: { width: 1024, height: 768 } });
		assert.equal(d.set, 0);
		assert.deepEqual(d.after?.points, { width: 1600, height: 1200 });
		assert.equal(parseMacDisplay('set none\n').set, 'none');
		assert.match(macModesText(d.modes), /^640×480 \(640×480 pixels, not for the desktop\), 1024×768/);
	});

	it('picks the smallest usable mode that holds a phone viewport and the 1280×800 window, or none', () => {
		const need = macNeed();
		// 844 tall below Safari's or Edge's bars, the menu bar and the Dock: more than 900.
		assert.ok(need.height > 900 && need.width >= 1280, JSON.stringify(need));
		const { modes } = parseMacDisplay(OUT);
		assert.deepEqual(chooseMacMode(modes, need)?.points, { width: 1600, height: 1200 });
		assert.equal(chooseMacMode(modes.slice(0, 4), need), undefined);
		// A mode not for the desktop is never taken, however large.
		assert.equal(chooseMacMode(parseMacDisplay('mode 3000x2000 3000x2000 60 0\n').modes, need), undefined);
	});
});
