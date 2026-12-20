import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	changeMeaning,
	chooseMode,
	displayScript,
	FRAME,
	frameOf,
	ON_SCREEN,
	parseDisplay,
	readDisplay,
	reservedOf,
	screenNeed,
	screenNeeds,
	unheld,
	WINDOW,
	windowFor,
	windowNeed
} from './display.ts';
import { DESKTOP, LANDSCAPE, PHONE } from '../../config/boxes.ts';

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

	it('holds a viewport whole below the bars, its frame below as thick as at the sides', () => {
		assert.deepEqual(frameOf({ left: 12, top: 80 }), size('24x92'));
		assert.deepEqual(windowFor(size('390x844'), frameOf({ left: 12, top: 80 })), size('414x936'));
		assert.deepEqual(windowFor(size('1280x800'), frameOf({ left: 6.5, top: 84.5 })), size('1293x891'));
	});

	it('needs the usual window and each viewport the suite finds controls in on the screen', () => {
		assert.deepEqual(
			ON_SCREEN.map((v) => [v.width, v.height]),
			[PHONE, LANDSCAPE, DESKTOP]
		);
		const needs = screenNeeds(WINDOW, FRAME, 1);
		assert.deepEqual(
			needs.map((n) => n.what),
			[
				'the 1280×800 window',
				'a 390×844 viewport (a 470×996 window)',
				'a 844×390 viewport (a 924×542 window)',
				'a 1280×800 viewport (a 1360×952 window)'
			]
		);
		// The phone's height and the desktop viewport's width, with the taskbar below.
		assert.deepEqual(screenNeed(screenNeeds(WINDOW, FRAME, 1, size('0x48'))), size('1360x1044'));
		assert.deepEqual(screenNeed(screenNeeds(WINDOW, FRAME, 1.25)), size('1700x1245'));
	});

	it('names what a screen cannot hold, with what it takes', () => {
		const needs = screenNeeds(WINDOW, FRAME, 1.5, size('0x48'));
		assert.deepEqual(unheld(needs, size('1920x1080')), [
			'the 1280×800 window takes 1920×1248',
			'a 390×844 viewport (a 470×996 window) takes 705×1542',
			'a 1280×800 viewport (a 1360×952 window) takes 2040×1476'
		]);
		assert.deepEqual(unheld(needs, size('2040x1542')), []);
		assert.deepEqual(unheld(needs, size('2038x1540'), 2), []);
	});

	// The modes a hosted Windows runner offered (CI run 50681728000).
	const RUNNER = '640x480 800x600 1024x768 1280x720 1152x864 1280x800 1366x768 1440x900 1280x1024 1600x900 1680x1050 1600x1200 1920x1080'
		.split(' ')
		.map(size);

	it('fits a runner at 100% only, its taskbar counted', () => {
		for (const taskbar of ['0x0', '0x40', '0x48'])
			assert.deepEqual(chooseMode(RUNNER, screenNeed(screenNeeds(WINDOW, FRAME, 1, size(taskbar)))), {
				mode: size('1680x1050'),
				fits: true
			});
		// 125%: 1700×1245, wider and higher than any mode; 150%: 2040×1542.
		for (const scale of [1.25, 1.5])
			assert.deepEqual(chooseMode(RUNNER, screenNeed(screenNeeds(WINDOW, FRAME, scale))), {
				mode: size('1920x1080'),
				fits: false
			});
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
		const withWork = parseDisplay('offered 1024x768\ncurrent 1024x768\nwork 1024x728')!;
		assert.deepEqual(withWork.work, size('1024x728'));
		assert.deepEqual(reservedOf(withWork), size('0x40'));
		assert.deepEqual(reservedOf(parseDisplay('current 1024x768')!), size('0x0'));
		assert.match(changeMeaning(-2), /BADMODE: the display does not offer/);
	});

	it('changes the mode only when given a size, with user32 rather than a Server-only cmdlet', () => {
		assert.match(displayScript(size('1920x1200')), /\[CiDisplay\]::Set\(1920, 1200\)/);
		assert.doesNotMatch(displayScript(), /::Set\(/);
		assert.doesNotMatch(displayScript(size('1920x1200')), /Set-DisplayResolution/);
		assert.match(displayScript(), /"work \$\(\[CiDisplay\]::Work\(\)\)"/);
	});

	it('reads this machine’s modes (reading only)', { skip: process.platform !== 'win32' }, () => {
		const display = readDisplay();
		assert.equal(display.set, undefined);
		assert.ok(display.work && display.work.height <= display.current.height, JSON.stringify(display));
		assert.ok(display.offered.length > 0 && display.current.width > 0, JSON.stringify(display));
	});
});
