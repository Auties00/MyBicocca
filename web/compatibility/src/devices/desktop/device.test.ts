// What a desktop browser's device must do in a certain order as it stops and between its windows, over a session and DevTools that are not the
// browser's (fixtures/standIn.ts).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { DesktopTarget, LaunchOptions } from './device.ts';
import { standIn, type StandIn } from './fixtures/standIn.ts';

// The same on every machine: no runner's own drivers, a screen that is there, and no process of the machine's.
const AWAY = ['RUNNER_ENVIRONMENT', 'GECKOWEBDRIVER', 'CHROMEWEBDRIVER', 'EDGEWEBDRIVER'] as const;
const kept = Object.fromEntries([...AWAY, 'DISPLAY', 'PATH'].map((name) => [name, process.env[name]]));
before(() => {
	for (const name of AWAY) delete process.env[name];
	Object.assign(process.env, { DISPLAY: ':0', PATH: '' });
});
after(() => {
	for (const [name, value] of Object.entries(kept))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

const SITE = 'http://127.0.0.1';
const desktop = (browser: 'chrome' | 'firefox') => ({ id: 'stand-in', runner: 'ubuntu-24.04', reportOnly: false, kind: 'desktop', browser, channel: 'stable', scale: 1 }) as DesktopTarget;
// Chrome's calls go over DevTools, and end with it; Firefox's have nothing else that ends them.
const BROWSERS: Record<string, [DesktopTarget, Partial<LaunchOptions> & { bidi?: boolean }]> = {
	Chrome: [desktop('chrome'), { headless: true }],
	Firefox: [desktop('firefox'), { bidi: true, installed: { version: '162.0', major: 162 } }]
};

/** With a call that never answers still in the page. */
async function stopped(browser: string, how: (device: StandIn['device']) => Promise<unknown>) {
	const it = await standIn(...BROWSERS[browser]!);
	try {
		await it.device.start(`${SITE}/blank`);
		await it.device.open(`${SITE}/page`);
		const waiting = it.device.callPage('never' as never, [], { timeout: 60_000 }).then(
			() => it.mark('the call answered'),
			() => it.mark('the call is told')
		);
		while (!it.log.some((line) => line.includes('page never('))) await new Promise(setImmediate);
		it.device.printWarm = true;
		it.log.length = 0;
		await how(it.device);
		await waiting;
		return { device: it.device, log: [...it.log] };
	} finally {
		await it.close();
	}
}

/** Over a page that is open. */
async function onPage(work: (it: StandIn) => Promise<void>) {
	const it = await standIn(...BROWSERS['Chrome']!);
	try {
		await it.device.start(`${SITE}/blank`);
		await it.device.open(`${SITE}/page`);
		await work(it);
	} finally {
		await it.close();
	}
}

// Side by side: nearly all of their time is the pauses a start makes.
describe('a browser that is stopped', { concurrency: true }, () => {
	for (const browser of Object.keys(BROWSERS)) for (const [name, how] of [
		['closed', (device: StandIn['device']) => device.close()],
		['opened again', (device: StandIn['device']) => device.reopen(`${SITE}/page`)],
		['restarted', (device: StandIn['device']) => device.restart()]
	] as const)
		it(`${browser}, ${name}, is no longer used, its DevTools closed and its calls told, before its session has ended`, async () => {
			const { log } = await stopped(browser, how);
			// What the stand-in sees while the session ends.
			const ended = log.findIndex((line) => line.startsWith('-- meanwhile'));
			assert.match(log[ended] ?? '', /DevTools connections open: 0; still running: (?!yes)/);
			const told = log.indexOf('-- the call is told');
			assert.ok(told >= 0 && told < ended, log.slice(0, ended + 3).join('\n'));
			const again = log.indexOf('a session');
			assert.equal(again > ended, name !== 'closed', log.join('\n'));
		});

	it('makes its first print anew once restarted', async () => {
		assert.equal((await stopped('Chrome', (device) => device.restart())).device.printWarm, false);
	});
});

describe('a browser with several windows', { concurrency: true }, () => {
	it('sends the page’s commands to the page’s window, whichever was chosen last', () =>
		onPage(async ({ device }) => {
			const { handle } = await (await device.on()).createWindow('tab');
			await device.select(handle);
			assert.equal(await (await device.on()).getUrl(), `${SITE}/page`);
		}));

	it('gives the focus back after a reset, to its own page and to a tab the page opened', () =>
		onPage(async ({ device, log, losesFocus }) => {
			const s = await device.on();
			const { handle } = await s.createWindow('tab');
			await device.select(handle);
			await s.navigateTo(`${SITE}/tab`);
			const tab = (await device.opened!()) as typeof device;
			losesFocus();
			for (const window of [tab, device]) {
				await window.reset();
				assert.equal(await (await window.on()).executeScript('return document.hasFocus()', []), true, log.join('\n'));
			}
		}));
});
