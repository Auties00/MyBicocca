import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import { PAINT_PROOF, clearDesktop, endScript, settingsScript, staysOver, toEnd, toMinimize, isHostedWindows, lyingOver, minimizeScript, NotShown, overBrowser, parseWindows, provenOnScreen, windowsScript, windowText, wslScript, type OnScreen } from './desktop.ts';

const AT = { x: 0, y: 0, width: 1920, height: 1200 };
const FIREFOX = 'firefox|10|MozillaWindowClass|0,0,1920,1200|Vuoto - Mozilla Firefox';
const BAR = 'explorer|2|Shell_TrayWnd|0,1130,2560,1200|';
const PAGE = 'WWAHost|3|Windows.UI.Core.CoreWindow|0,0,2560,1600|Microsoft account';
const names = (lines: string[], browser = 'firefox') => lyingOver(parseWindows(lines.join('\r\n')), browser).map((w) => w.process);

describe('the windows over the browser', () => {
	it('are read with their place and their title, whatever is in it', () => {
		const [w, ...more] = parseWindows('noise\r\nApp|7|Kind|-8,-8,1288,808|One | two\r\n');
		assert.deepEqual(w, { process: 'App', pid: 7, kind: 'Kind', at: { x: -8, y: -8, width: 1296, height: 816 }, title: 'One | two' });
		assert.deepEqual(more, []);
		assert.equal(windowText(w), 'App "One | two" (Kind, 1296×816 at -8,-8)');
	});

	it('are those of other programs seen on its place, its own menus and Windows’ taskbar aside', () => {
		assert.deepEqual(names([PAGE, FIREFOX, 'firefox|10|MozillaDropShadowWindowClass|50,50,300,400|', BAR]), ['WWAHost']);
		assert.deepEqual(names([FIREFOX]), []);
		assert.deepEqual(names([FIREFOX], 'msedge'), ['firefox']);
	});

	it('are asked for point by point on its place, not taken from Windows’ list, which leaves its own pages out', () => {
		const script = windowsScript({ x: 0, y: 12, width: 1920, height: 1200 });
		assert.match(script, /\[CiWindows\]::At\(0, 12, 1920, 1200, 15\)$/);
		assert.match(script, /WindowFromPoint\(p\)/);
	});

	it('count only when they are still there at a second look: a notification goes by itself', async () => {
		const looks = (...seen: string[][]) => async () => seen.shift()!;
		assert.deepEqual(await staysOver(looks([]), 5), []);
		assert.deepEqual(await staysOver(looks(['New notification'], []), 5), []);
		assert.deepEqual(await staysOver(looks(['Setup'], ['Setup']), 5), ['Setup']);
	});

	it('are never listed on a person’s computer', async () => {
		const kept = process.env.RUNNER_ENVIRONMENT;
		process.env.RUNNER_ENVIRONMENT = 'self-hosted';
		try {
			assert.equal(isHostedWindows(), false);
			assert.deepEqual(await overBrowser('firefox', AT), []);
			await assert.rejects(clearDesktop(AT), /only on a runner GitHub hosts/);
		} finally {
			if (kept === undefined) delete process.env.RUNNER_ENVIRONMENT;
			else process.env.RUNNER_ENVIRONMENT = kept;
		}
	});
});

const GUARD =
	"$ErrorActionPreference = 'Stop'\nif ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }\n";

describe('clearing the desktop', () => {
	it('changes settings and ends programs by scripts that refuse by themselves off a hosted runner', () => {
		for (const [script, changes] of [
			[settingsScript(), ['New-Item', 'Set-ItemProperty', 'Set-NetFirewallProfile']],
			[endScript([3, 4]), ['3,4', 'Stop-Process']],
			[wslScript(), ['New-Item', 'Set-ItemProperty']],
			[minimizeScript([3, 4]), ['Add-Type', 'Minimize(@(3,4))']],
			[windowsScript(), ['Add-Type']]
		] as const) {
			assert.ok(script.startsWith(GUARD));
			const refuses = script.indexOf('throw');
			for (const change of changes) assert.ok(script.indexOf(change) > refuses, change);
		}
		assert.match(settingsScript(), /'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE'/);
		assert.match(settingsScript(), /-Name DisablePrivacyExperience -Value 1 -Type DWord$/m);
		assert.match(settingsScript(), /^Set-NetFirewallProfile -All -NotifyOnListen False$/m);
	});

	it('answers wsl.exe with a program without a window, only on a Windows 11 without WSL', () => {
		const script = wslScript();
		const order = ['ProductType -ne 1) { return }', 'WSL\\wsl.exe") { return }', "Image File Execution Options\\wsl.exe'", 'New-Item', '-Name Debugger -Value $nothing'].map((s) => script.indexOf(s));
		assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
		assert.match(script, /\$nothing = "\$env:windir\\System32\\systray\.exe"/);
	});

	it('ends what a fresh Windows shows over it, and only minimizes the runner’s own console', () => {
		const windows = parseWindows([
			PAGE,
			'StartMenuExperienceHost|5|Windows.UI.Core.CoreWindow|0,0,2560,1528|Start',
			'PickerHost|6|Shell_SystemDialog|283,151,741,568|Windows Security',
			'SystemPropertiesPerformance|8|#32770|1179,1001,1809,1289|System Properties',
			'WindowsTerminal|9|CASCADIA_HOSTING_WINDOW_CLASS|18,26,1062,661|C:\\Windows\\system32\\wsl.exe',
			'WindowsTerminal|11|CASCADIA_HOSTING_WINDOW_CLASS|18,26,1062,661|PowerShell',
			'notepad|13|Notepad|130,130,1123,649|C:\\Windows\\system32\\wsl.exe',
			'wsl|12|ConsoleWindowClass|130,130,1123,649|C:\\Windows\\system32\\wsl.exe',
			'hosted-compute-agent|7|ConsoleWindowClass|31,156,1024,675|agent',
			'explorer|2|Progman|0,0,2560,1600|Program Manager'
		].join('\n'));
		assert.deepEqual(toEnd(windows).map((w) => w.pid), [3, 5, 6, 8, 9, 12]);
		assert.deepEqual(toMinimize(windows).map((w) => w.pid), [7]);
	});
});

/** A picture of the screen, with the first `shown` of the three markers in it. */
function picture(shown: number) {
	const png = new PNG({ width: 400, height: 300 });
	png.data.fill(255);
	MARKERS.slice(0, shown).forEach((hex, i) => {
		const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
		for (let y = 100 + i * 24; y < 112 + i * 24; y++) for (let x = 200; x < 212; x++) png.data.set([r, g, b, 255], 4 * (y * 400 + x));
	});
	return PNG.sync.write(png);
}

function screen(pictures: Buffer[], over: OnScreen['over'] = async () => []) {
	const done: string[] = [];
	return {
		done,
		it: {
			paint: async () => done.push('paint'),
			erase: async () => done.push('erase'),
			picture: async () => (done.push('look'), pictures.length > 1 ? pictures.shift()! : pictures[0]),
			over
		}
	};
}

describe('the page on the screen', () => {
	it('is drawn in its own colours under forced colours, which would paint its markers over', () => {
		assert.match(PAINT_PROOF, /forced-color-adjust:none/);
	});

	it('is proven by its three markers, taken away after', async () => {
		const s = screen([picture(3)]);
		assert.equal(await provenOnScreen(s.it), undefined);
		assert.deepEqual(s.done, ['paint', 'look', 'erase']);
	});

	it('may come while a window of the system goes away, and that is said', async () => {
		const s = screen([picture(0), picture(3)]);
		assert.match((await provenOnScreen(s.it, 100))!, /showed on the screen only after \d+\.\d s/);
	});

	for (const [what, shown] of [['hidden', 0], ['partly covered', 1]] as const)
		it(`is refused when ${what}, with the window that lies over it`, async () => {
			const s = screen([picture(shown)], async () => ['Setup "Choose" (B, 2560×1600 at 0,0)']);
			await assert.rejects(provenOnScreen(s.it, 30), /does not show the browser's page .*Over it: Setup "Choose"/);
			assert.equal(s.done.at(-1), 'erase');
			await assert.rejects(provenOnScreen(s.it, 30), NotShown);
		});

	it('is refused also when the windows cannot be listed', async () => {
		const s = screen([picture(0)], async () => Promise.reject(Error('no list')));
		await assert.rejects(provenOnScreen(s.it, 30), /does not show the browser's page .*the windows could not be listed: no list/);
	});
});
