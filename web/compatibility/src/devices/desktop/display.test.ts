import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	changeMeaning,
	chooseMode,
	displayScript,
	parseDisplay,
	readDisplay,
	WINDOW,
	windowNeed
} from './display.ts';

const size = (text: string) => {
	const [width, height] = text.split('x').map(Number);
	return { width, height };
};
// A display adapter's list, in its own order.
const OFFERED = '1024x768 800x600 1920x1080 1280x1024 1600x1200 1680x1050 1280x800 1600x900'
	.split(' ')
	.map(size);

describe('the Windows display', () => {
	it('takes the window at the target’s scaling', () => {
		assert.deepEqual(windowNeed(WINDOW, 1), size('1280x800'));
		assert.deepEqual(windowNeed(WINDOW, 1.25), size('1600x1000'));
		assert.deepEqual(windowNeed(WINDOW, 1.5), size('1920x1200'));
		assert.deepEqual(windowNeed({ width: 1001, height: 1001 }, 1.25), size('1252x1252'));
	});

	it('sets the smallest mode that holds the window, by both sides', () => {
		assert.deepEqual(chooseMode(OFFERED, windowNeed(WINDOW, 1)), {
			mode: size('1280x800'),
			fits: true
		});
		// 1600×900 is too short; 1600×1200 and 1920×1080 hold it too, but are larger.
		assert.deepEqual(chooseMode(OFFERED, windowNeed(WINDOW, 1.25)), {
			mode: size('1680x1050'),
			fits: true
		});
	});

	it('sets the largest mode when none holds the window, and says so', () => {
		// 1920×1080 is wide enough but too short, 1600×1200 tall enough but too narrow.
		assert.deepEqual(chooseMode(OFFERED, windowNeed(WINDOW, 1.5)), {
			mode: size('1920x1080'),
			fits: false
		});
		assert.throws(() => chooseMode([], size('1x1')), /no mode/);
	});

	it('reads what the script printed, the current mode among those offered', () => {
		assert.deepEqual(parseDisplay('offered 800x600 1024x768\r\nset -2\r\ncurrent 1024x768\r\n'), {
			offered: [size('800x600'), size('1024x768')],
			current: size('1024x768'),
			set: -2
		});
		assert.deepEqual(parseDisplay('offered \ncurrent 1024x768'), {
			offered: [size('1024x768')],
			current: size('1024x768')
		});
		assert.equal(parseDisplay('offered 800x600'), undefined);
		assert.match(changeMeaning(-2), /BADMODE: the display does not offer/);
	});

	it('changes the mode only when given a size, with user32 rather than a Server-only cmdlet', () => {
		assert.match(displayScript(size('1920x1200')), /\[CiDisplay\]::Set\(1920, 1200\)/);
		assert.doesNotMatch(displayScript(), /::Set\(/);
		assert.doesNotMatch(displayScript(size('1920x1200')), /Set-DisplayResolution/);
	});

	it('reads this machine’s modes (reading only)', { skip: process.platform !== 'win32' }, () => {
		const display = readDisplay();
		assert.equal(display.set, undefined);
		assert.ok(display.offered.length > 0 && display.current.width > 0, JSON.stringify(display));
	});
});
