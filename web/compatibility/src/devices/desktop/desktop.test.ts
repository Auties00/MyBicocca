// The looks at the screen decode real pictures, which takes as long as the machine is busy: no limit here is measured by it.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import { PAINT_PROOF, clearDesktop, staysOver, toEnd, toMinimize, isHostedWindows, lyingOver, NotShown, overBrowser, placeArgs, provenOnScreen, Windows, windowText, type OnScreen } from './desktop.ts';
import { scriptCommand } from './powershell.ts';

const AT = { x: 0, y: 0, width: 1920, height: 1200 };
/** A window as scripts/windows.ps1 says it. */
const said = (process: string, pid: number, kind: string, title: string, [left, top, right, bottom] = [0, 0, 1920, 1200]) => ({ process, pid, kind, title, left, top, right, bottom });
const FIREFOX = said('firefox', 10, 'MozillaWindowClass', 'Vuoto - Mozilla Firefox');
const BAR = said('explorer', 2, 'Shell_TrayWnd', '', [0, 1130, 2560, 1200]);
const PAGE = said('WWAHost', 3, 'Windows.UI.Core.CoreWindow', 'Microsoft account', [0, 0, 2560, 1600]);
const names = (windows: unknown[], browser = 'firefox') => lyingOver(Windows.parse(windows), browser).map((w) => w.process);

describe('the windows over the browser', () => {
	it('are read with their place and their title, on one line', () => {
		const [w] = Windows.parse([said('App', 7, 'Kind', ' One |\r\ntwo ', [-8, -8, 1288, 808])]);
		assert.deepEqual(w, { process: 'App', pid: 7, kind: 'Kind', at: { x: -8, y: -8, width: 1296, height: 816 }, title: 'One |  two' });
		assert.equal(windowText(w!), 'App "One |  two" (Kind, 1296×816 at -8,-8)');
	});

	it('are those of other programs seen on its place, its own menus and Windows’ taskbar aside', () => {
		assert.deepEqual(names([PAGE, FIREFOX, said('firefox', 10, 'MozillaDropShadowWindowClass', '', [50, 50, 300, 400]), BAR]), ['WWAHost']);
		assert.deepEqual(names([FIREFOX]), []);
		assert.deepEqual(names([FIREFOX], 'msedge'), ['firefox']);
	});

	// Listed on a hosted runner only, so held by what the script asks.
	it('are asked for point by point on its place, not taken from Windows’ list, which leaves its own pages out', () => {
		assert.deepEqual(placeArgs({ x: 3, y: 12, width: 1920, height: 1200 }), { Left: 3, Top: 12, Width: 1920, Height: 1200, Points: 15 });
		assert.match(script('windows').at(-1)!, /@\(\[CiWindows\]::At\(\$Left, \$Top, \$Width, \$Height, \$Points\)\)$/);
		const code = readFileSync(new URL('./scripts/windows.cs', import.meta.url), 'utf8');
		const at = code.slice(code.indexOf('CiWindow[] At('), code.indexOf('void Minimize('));
		assert.match(at, /for \(int i = 0; i < points; i\+\+\)\s+for \(int j = 0; j < points; j\+\+\)/);
		assert.match(at, /WindowFromPoint\(p\)/);
		assert.doesNotMatch(at, /EnumWindows|FindWindowEx/);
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

const from = (module: string, ...commands: string[]) => Object.fromEntries(commands.map((command) => [command, module]));

/** A script as it is run: its comments aside. */
function script(name: Parameters<typeof scriptCommand>[0]): string[] {
	const [, args] = scriptCommand(name);
	return readFileSync(args[args.indexOf('-File') + 1]!, 'utf8')
		.split(/\r?\n/)
		.filter((line) => line && !line.startsWith('#'));
}

describe('clearing the desktop', () => {
	it('lists windows, changes settings and ends programs by scripts that refuse by themselves off a hosted runner', () => {
		for (const [name, parameters] of [
			['windows', '[int]$Left, [int]$Top, [int]$Width, [int]$Height, [int]$Points'],
			['minimizeWindows', '[string]$Pids'],
			['endPrograms', '[string]$Pids'],
			['askNothing', undefined],
			['noWslWindow', undefined]
		] as const) {
			const lines = script(name);
			if (parameters) assert.equal(lines.shift(), `param(${parameters})`);
			assert.deepEqual(lines.slice(0, 2), [
				"$ErrorActionPreference = 'Stop'",
				"if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }"
			], name);
		}
		const settings = script('askNothing');
		assert.ok(settings.includes("$oobe = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE'"));
		assert.ok(settings.includes('Set-ItemProperty -Path $oobe -Name DisablePrivacyExperience -Value 1 -Type DWord'));
		assert.ok(settings.includes('Set-NetFirewallProfile -All -NotifyOnListen False'));
	});

	it('answers wsl.exe with a program without a window, only on a Windows 11 without WSL', () => {
		const text = script('noWslWindow').join('\n');
		const order = ["ProductType -ne 1) { return 'false' }", "WSL\\wsl.exe\") { return 'false' }", "Image File Execution Options\\wsl.exe'", 'New-Item', '-Name Debugger -Value $nothing'].map((s) => text.indexOf(s));
		assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
		assert.match(text, /\$nothing = "\$env:windir\\System32\\systray\.exe"/);
	});

	it('names the module of every command a script uses, so that PowerShell looks for none', () => {
		const MODULES: Record<string, string> = {
			...from('Microsoft.PowerShell.Core', 'ForEach-Object', 'Import-Module', 'Out-Null', 'Where-Object'),
			...from('Microsoft.PowerShell.Utility', 'Add-Type', 'ConvertTo-Json', 'New-Object'),
			...from('Microsoft.PowerShell.Management', 'Get-ItemProperty', 'Join-Path', 'New-Item', 'Set-ItemProperty', 'Stop-Process', 'Test-Path'),
			...from('Microsoft.PowerShell.Archive', 'Expand-Archive'),
			...from('CimCmdlets', 'Get-CimInstance'),
			...from('NetSecurity', 'Set-NetFirewallProfile'),
			...from('PKI', 'Import-Certificate')
		};
		const files = readdirSync(new URL('./scripts/', import.meta.url)).filter((file) => file.endsWith('.ps1'));
		assert.ok(files.length > 0);
		for (const file of files) {
			const text = script(file.slice(0, -'.ps1'.length) as Parameters<typeof scriptCommand>[0]).join('\n');
			const named = ['Microsoft.PowerShell.Core', ...(/^Import-Module (.+)$/m.exec(text)?.[1]?.split(', ') ?? [])];
			for (const [command] of text.matchAll(/\b[A-Z][a-z]+-[A-Z]\w+/g)) assert.ok(named.includes(MODULES[command] ?? `the module of ${command}`), `${file}: ${command}`);
		}
	});

	it('runs on a machine that runs no scripts of its own, each parameter by its name', () => {
		const [program, args] = scriptCommand('windows', { Left: -8, Points: 15 });
		assert.equal(program, 'powershell');
		assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File']);
		assert.deepEqual(args.slice(6), ['-Left', '-8', '-Points', '15']);
	});

	it('ends what a fresh Windows shows over it, and only minimizes the runner’s own console', () => {
		const windows = Windows.parse([
			PAGE,
			said('StartMenuExperienceHost', 5, 'Windows.UI.Core.CoreWindow', 'Start'),
			said('PickerHost', 6, 'Shell_SystemDialog', 'Windows Security'),
			said('SystemPropertiesPerformance', 8, '#32770', 'System Properties'),
			said('WindowsTerminal', 9, 'CASCADIA_HOSTING_WINDOW_CLASS', 'C:\\Windows\\system32\\wsl.exe'),
			said('WindowsTerminal', 11, 'CASCADIA_HOSTING_WINDOW_CLASS', 'PowerShell'),
			said('notepad', 13, 'Notepad', 'C:\\Windows\\system32\\wsl.exe'),
			said('wsl', 12, 'ConsoleWindowClass', 'C:\\Windows\\system32\\wsl.exe'),
			said('hosted-compute-agent', 7, 'ConsoleWindowClass', 'agent'),
			said('explorer', 2, 'Progman', 'Program Manager')
		]);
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
		assert.match((await provenOnScreen(s.it))!, /showed on the screen only after 2\.0 s/);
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
