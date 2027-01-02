import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { run } from '../../core/process.ts';
import {
	barsOf,
	changeArgs,
	changeMeaning,
	chooseMode,
	Display,
	FRAME,
	frameOf,
	hostedMode,
	linuxScreen,
	needsVirtual,
	notSole,
	ON_SCREEN,
	readDisplay,
	readVirtual,
	reservedOf,
	scalePercent,
	scaleStep,
	screenNeed,
	screenNeeds,
	TASKBAR,
	unheld,
	virtualModes,
	virtualSettings,
	VirtualState,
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

	it('reads the bars from the window and its page, the side kept where only the height is known', () => {
		assert.deepEqual(barsOf(size('1280x800'), size('1256x708')), { left: 12, top: 80 });
		// An infobar 33 high, the width emulated: the side measured before.
		assert.deepEqual(barsOf(size('1280x936'), { height: 811 }, 12), { left: 12, top: 113 });
		assert.deepEqual(barsOf(size('1280x800'), size('1300x900')), { left: 0, top: 0 });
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

	it('keeps the hosted display for a target at 100% it holds, and needs the virtual one otherwise', () => {
		// The runner as it starts: 1024×768, its taskbar 48 high at 100%.
		const runner = { offered: RUNNER, current: size('1024x768'), work: size('1024x720') };
		assert.deepEqual(hostedMode(runner, 1).mode, size('1680x1050'));
		assert.deepEqual(hostedMode(runner, 1).reserved, size('0x48'));
		assert.equal(needsVirtual(runner, 1), false);
		// Scaled targets: the hosted display holds none, and would keep Windows at 100% if it did.
		assert.equal(needsVirtual(runner, 1.25), true);
		assert.equal(needsVirtual(runner, 1.5), true);
		const huge = { offered: [size('3840x2400')], current: size('3840x2400'), work: size('3840x2340') };
		assert.equal(hostedMode(huge, 1.25).fits, true);
		assert.equal(needsVirtual(huge, 1.25), true, 'a scaled target sees Windows at its scaling');
		// A display whose largest mode is too short for the phone's window at 100%: the virtual one.
		const short = { offered: RUNNER.filter((m) => m.height < 1000), current: size('1024x768'), work: size('1024x720') };
		assert.equal(hostedMode(short, 1).fits, false);
		assert.equal(needsVirtual(short, 1), true);
		// A taskbar that leaves too little: the same.
		const tall = { offered: [size('1680x1050')], current: size('1680x1050'), work: size('1680x950') };
		assert.match(unheld(hostedMode(tall, 1).needs, size('1680x1050')).join(), /viewport/);
		assert.equal(needsVirtual(tall, 1), true);
	});

	it('takes what the script says, the current mode among those offered', () => {
		const said = { offered: [size('800x600'), size('1024x768')], current: size('1024x768'), work: size('1024x728'), set: -2 };
		assert.deepEqual(Display.parse(said), said);
		assert.deepEqual(reservedOf(Display.parse(said)), size('0x40'));
		assert.deepEqual(Display.parse({ ...said, offered: [] }).offered, [size('1024x768')]);
		assert.throws(() => Display.parse({ ...said, current: null }), /current/);
		assert.match(changeMeaning(-2), /BADMODE: the display does not offer/);
	});

	it('reads this machine’s modes (reading only)', { skip: process.platform !== 'win32' }, async () => {
		const display = await readDisplay();
		assert.equal(display.set, undefined);
		assert.ok(display.work.height <= display.current.height, JSON.stringify(display));
		// Width and height as Windows itself has them, each in its place.
		const { stdout } = await run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Where-Object CurrentHorizontalResolution | ForEach-Object { "$($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution)" }'], { limit: 60_000 });
		assert.ok(stdout.trim().split(/\s+/).includes(`${display.current.width}x${display.current.height}`), `${JSON.stringify(display.current)}, not one of ${stdout}`);
	});

	it('gives the virtual display the smallest panel that holds the target, beside 1920×1080', () => {
		assert.deepEqual(virtualModes(1), [size('1920x1080')]);
		assert.deepEqual(virtualModes(1.25), [size('1920x1080'), size('2560x1440')]);
		assert.deepEqual(virtualModes(1.5), [size('1920x1080'), size('2560x1600')]);
		for (const scale of [1, 1.25, 1.5]) {
			const taskbar = { width: 0, height: Math.ceil(TASKBAR * scale) };
			const needs = screenNeeds(WINDOW, FRAME, scale, taskbar);
			assert.deepEqual(unheld(needs, virtualModes(scale).at(-1)!), [], String(scale));
		}
	});

	it('lists exactly the modes given in the driver’s settings, and nothing else of them changes', () => {
		const template = `<vdd_settings>
    <monitors><count>1</count></monitors>
    <resolutions>
        <resolution><width>3840</width><height>2160</height><refresh_rate>60</refresh_rate></resolution>
    </resolutions>
    <global><g_refresh_rate>60</g_refresh_rate></global>
</vdd_settings>`;
		const out = virtualSettings(template, [size('1920x1080'), size('2880x1800')]);
		const listed = [...out.matchAll(/<width>(\d+)<\/width>\s*<height>(\d+)<\/height>/g)].map((m) => `${m[1]}x${m[2]}`);
		assert.deepEqual(listed, ['1920x1080', '2880x1800']);
		const outside = (text: string) => text.replace(/<resolutions>[\s\S]*<\/resolutions>/, '');
		assert.equal(outside(out), outside(template));
		assert.throws(() => virtualSettings('<vdd_settings/>', [size('1920x1080')]), /0 <resolutions> blocks/);
	});

	it('sets Windows’ scaling in steps from the one it recommends for the display', () => {
		// Recommended 150% (two steps above 100%), offered up to 225%, now at 125%.
		const range = { min: -2, current: -1, max: 3 };
		assert.equal(scalePercent(range), 125);
		assert.equal(scaleStep(100, range), -2);
		assert.equal(scaleStep(150, range), 0);
		assert.equal(scaleStep(225, range), 3);
		assert.throws(() => scaleStep(250, range), /offers 100% to 225% scaling, not 250%/);
		assert.throws(() => scaleStep(110, range), /no 110% scaling/);
		// Recommended 100%: steps are the index itself; past 250% the steps are 50 apart.
		assert.equal(scaleStep(125, { min: 0, current: 0, max: 8 }), 1);
		assert.equal(scalePercent({ min: 0, current: 8, max: 8 }), 350);
	});

	it('takes the virtual display as the desktop’s only once nothing else is part of it', () => {
		const [HOSTED, VIRTUAL] = [String.raw`\\.\DISPLAY1`, String.raw`\\.\DISPLAY2`];
		const adapter = (name: string, flags: number, at: string | null) => ({ name, description: name === HOSTED ? 'Microsoft Hyper-V Video' : 'Virtual Display Driver', flags, size: at && size(at) });
		const offered = [size('1920x1080'), size('2560x1440')];
		// As scripts/virtualDisplay.ps1 says it: null for what there is not.
		const before = VirtualState.parse({ adapters: [adapter(HOSTED, 5, '1024x768'), adapter(VIRTUAL, 1, '1920x1080')], virtual: VIRTUAL, paths: 2, offered, current: size('1920x1080'), dpi: 96, work: size('1024x720') });
		assert.equal(before.scale, undefined);
		assert.equal(
			notSole(before),
			String.raw`the virtual display is not the primary one, \\.\DISPLAY1 still part of the desktop, 2 active display paths`
		);
		const after = VirtualState.parse({ adapters: [adapter(HOSTED, 0, null), adapter(VIRTUAL, 5, '2560x1440')], virtual: VIRTUAL, scaled: 0, paths: 1, offered, current: size('2560x1440'), scale: { min: -1, current: 0, max: 4 }, dpi: 120, work: size('2560x1380') });
		assert.equal(notSole(after), undefined);
		assert.deepEqual(after.scale, { min: -1, current: 0, max: 4 });
		assert.equal(after.adapters[0]!.size, undefined);
		assert.equal(after.scaled, 0);
		const hosted = VirtualState.parse({ adapters: [adapter(HOSTED, 5, '1024x768')], virtual: null, paths: 1, dpi: 96, work: size('1024x720') });
		assert.deepEqual([hosted.virtual, hosted.current, hosted.offered], [undefined, undefined, []]);
		assert.equal(notSole(hosted), 'there is no virtual display');
	});

	it('asks for a change only when given one: a mode by its sides, or a step, the recommended one (0) too', () => {
		assert.deepEqual(changeArgs(), {});
		assert.deepEqual(changeArgs({ mode: size('2560x1440') }), { Width: 2560, Height: 1440 });
		for (const scale of [-1, 0, 2]) assert.deepEqual(changeArgs({ scale }), { Step: scale });
	});

	it('reads this machine’s displays as the virtual display needs them (reading only)', { skip: process.platform !== 'win32' }, async () => {
		const state = await readVirtual();
		assert.ok(state.adapters.some((a) => a.flags & 0x4), JSON.stringify(state));
		assert.ok(state.paths > 0 && state.dpi >= 96, JSON.stringify(state));
		if (state.paths === 1) assert.ok(state.scale && scalePercent(state.scale), JSON.stringify(state));
	});
});

describe('the Linux virtual screen', () => {
	it('holds every viewport below bars far taller than any measured', () => {
		const screen = linuxScreen();
		assert.deepEqual(screen, size('1920x1200'));
		// Brave 159 on Ubuntu 24.04 (CI run 50716138970): 0 at the side, 171 at the top.
		assert.deepEqual(unheld(screenNeeds(WINDOW, frameOf({ left: 0, top: 171 }), 1), screen), []);
		// Bars twice as tall as Brave's, with side panels, still fit; bars taller than the screen do not.
		assert.deepEqual(unheld(screenNeeds(WINDOW, frameOf({ left: 40, top: 316 }), 1), screen), []);
		assert.deepEqual(unheld(screenNeeds(WINDOW, frameOf({ left: 0, top: 400 }), 1), screen), [
			'a 390×844 viewport (a 390×1244 window) takes 390×1244'
		]);
	});
});
