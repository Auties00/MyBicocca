// What a desktop browser's device asks of the driver and of DevTools, and in which order, for each kind of browser: the
// order is part of what keeps the browsers' faults away (the comments in device.ts say which). Kept beside this file;
// written anew, where a change of it is meant, by `node --test --test-update-snapshots src/devices/desktop/device.calls.test.ts`.
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test, type TestContext } from 'node:test';
import type { Device } from '../device.ts';
import type { DesktopTarget, LaunchOptions } from './device.ts';
import { sameOrder } from '../fixtures/callOrder.ts';
import { standIn, type StandIn } from './fixtures/standIn.ts';

// The same on every machine: no runner's own screen, which would be pictured, nor its drivers.
const AWAY = ['RUNNER_ENVIRONMENT', 'GECKOWEBDRIVER', 'CHROMEWEBDRIVER', 'EDGEWEBDRIVER'] as const;
const kept = Object.fromEntries([...AWAY, 'DISPLAY', 'PATH'].map((name) => [name, process.env[name]]));
before(() => {
	for (const name of AWAY) delete process.env[name];
	// A screen that is there, so that none is started.
	process.env.DISPLAY = ':0';
	// No process of the machine's is the stand-in's: the program that lists them is not found, and none are.
	process.env.PATH = '';
});
after(() => {
	for (const [name, value] of Object.entries(kept))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

const common = { id: 'stand-in', runner: 'ubuntu-24.04', reportOnly: false } as const;
const desktop = (browser: 'chrome' | 'firefox' | 'safari') => ({ ...common, kind: 'desktop', browser, channel: 'stable', scale: 1 }) as DesktopTarget;
const other = (browser: 'opera' | 'brave') => ({ ...common, kind: 'other', browser }) as DesktopTarget;
const BROWSERS: [string, DesktopTarget, Partial<LaunchOptions> & { bidi?: boolean; startsOn?: string }][] = [
	// Node stands in for the browser an app's window is asked of: it ends at once, refusing the arguments.
	['Chrome with a window', desktop('chrome'), { startsOn: 'chrome://newtab/', installed: { binary: process.execPath, version: '159.0', major: 159 } }],
	['Chrome without one', desktop('chrome'), { headless: true }],
	['Opera', other('opera'), { startsOn: 'chrome://startpageshared/' }],
	['Brave', other('brave'), {}],
	['Firefox over BiDi', desktop('firefox'), { bidi: true, installed: { version: '162.0', major: 162 } }],
	['Firefox 115', { ...common, kind: 'old', browser: 'firefox', old: 115, why: 'esr' } as unknown as DesktopTarget, { installed: { version: '115.0', major: 115 } }],
	['Safari', desktop('safari'), {}]
];

const SITE = 'http://127.0.0.1';
const button = { css: 'button', text: 'Vai' };

/** What a scenario does with a device, step by step; a step the browser cannot do is left out, as by the suite. */
async function everything({ device, mark, opensAtPress, opensLater, dialog, dies, popup }: StandIn) {
	const step = async (name: string, work: (() => Promise<unknown>) | undefined) => {
		mark(name + (work ? '' : ': not here'));
		if (work) await work().catch((error: unknown) => mark(`failed: ${String(error).split('\n')[0]}`));
	};
	await step('start', () => device.start(`${SITE}/blank`));
	await step('open', () => device.open(`${SITE}/page`));
	await step('call', () => device.call('url', []));
	await step('locate', () => device.locate(button));
	await step('press', () => device.press(button));
	await step('fill', () => device.fill({ css: 'input' }, 'ab'));
	await step('key', () => device.key('Tab'));
	await step('swipe', () => device.swipe({ x: 10, y: 20 }, { x: 10, y: 5 }, 200));
	await step('back', () => device.back());
	await step('forward', () => device.forward());
	await step('reload', () => device.reload());
	await step('screenshot', () => device.screenshot('viewport'));
	await step('the size of a phone', () => device.window.resize(390, 844, 2));
	await step('a larger one', () => device.window.resize(1400, 900));
	await step('dark', device.apply && (() => device.apply!({ colorScheme: 'dark' })));
	await step('a size only read at the start', device.apply && (() => device.apply!({ minimumFontSize: 24 })));
	await step('a slow processor', device.cpu && (() => device.cpu!(4)));
	await step('print', device.print && (() => device.print!()));
	opensAtPress(`${SITE}/tab`);
	await step('press that opens a tab', () => device.press(button));
	await step('the tab, used and closed', async () => {
		const tab = await device.opened!();
		await tab.open(`${SITE}/next`);
		await tab.press(button);
		await tab.close();
	});
	if (device.options.installed?.binary) {
		opensLater(`${SITE}/app`);
		let app: Device | undefined;
		await step('an app installed', async () => (app = await device.install!(`${SITE}/app`)));
		await step('the app used', async () => {
			await app!.open(`${SITE}/next`);
			await app!.press(button);
			await app!.reset();
		});
		opensLater(`${SITE}/app`);
		await step('the app opened again, and closed', async () => {
			await app!.reopen(`${SITE}/app`);
			await app!.close();
		});
	}
	popup(`${SITE}/popup`);
	await step('a popup is answered', () => device.popups!.answer());
	await step('the tab replaced', device.replaceTab && (() => device.replaceTab!(`${SITE}/blank`)));
	await step('alive', () => device.alive());
	opensAtPress(`${SITE}/tab`);
	await step('a tab opened and left', async () => {
		await device.press(button);
		await device.opened!();
	});
	dialog('Sure?');
	await step('reset after a changed setting', () => device.reset());
	await step('reset', () => device.reset());
	// A call still waiting in the page as its browser is stopped: told before the session is ended.
	const waiting = device.callPage('never' as never, [], { timeout: 60_000 }).catch((error: unknown) => mark(`the waiting call ends: ${String(error).split('\n')[0]}`));
	// Long enough for a classic driver, asked for the answer every 100 ms, to be asked many times (`waitsOnce`).
	await delay(1500);
	await step('reopen, a call waiting', () => device.reopen(`${SITE}/page`));
	await waiting;
	device.printWarm = true;
	dies();
	await step('the browser dies', () => device.open(`${SITE}/page`));
	await step('dead', async () => mark(`alive: ${await device.alive()}`));
	await step('restart', () => device.restart());
	mark(`its first print made: ${device.printWarm}`);
}

// Side by side: nearly all of their time is the pauses a start makes.
describe('the calls to the driver and DevTools, in their order', { concurrency: true }, () => {
	for (const [name, target, options] of BROWSERS)
		test(name, { timeout: 120_000 }, async (t: TestContext) => {
			const it = await standIn(target, options);
			try {
				await everything(it);
				it.mark('close');
			} finally {
				await it.close();
			}
			sameOrder(t, it.log);
		});
});
