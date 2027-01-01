// What an iOS device asks of Appium, of simctl and of the Mac, and in which order: the order is part of what keeps the
// browsers' faults away (the comments in device.ts say which). Kept beside this file; written anew, where a change of it
// is meant, by `node --test --test-update-snapshots src/devices/ios/device.calls.test.ts`.
import '../../jumpingClock.ts';
import { after, before, test, type TestContext } from 'node:test';
import { sameOrder } from '../fixtures/callOrder.ts';
import { standIn, type StandIn } from './fixtures/standIn.ts';
import type { IosTarget } from './versions.ts';

const ios = (of: Partial<IosTarget>) =>
	({ kind: 'ios', id: 'stand-in', runner: 'macos-15', reportOnly: false, browser: 'safari', version: '18.6', family: 'phone', device: 'iPhone 16', screen: { text: 1, dark: false, turned: false, bars: 'bottom' }, ...of }) as IosTarget;
const DEVICES: [string, IosTarget][] = [
	['Safari on an iPhone, iOS 18.6', ios({})],
	['Safari on an iPhone, iOS 15.5', ios({ version: '15.5', device: 'iPhone 13' })],
	['Safari on an iPhone on its side, iOS 27.2', ios({ version: '27.2', device: 'iPhone 17', screen: { text: 1, dark: true, turned: true } })],
	['Safari on an iPhone, iOS 26.0, which keeps a keyboard’s mark', ios({ version: '26.0', device: 'iPhone 16e', screen: { text: 1, dark: false, turned: false } })],
	['Safari on an iPad, iPadOS 18.6', ios({ family: 'tablet', device: 'iPad (A16)', screen: { text: 1, dark: false, turned: false } })],
	['Firefox on an iPhone, iOS 26.5', ios({ browser: 'firefox', version: '26.5', device: 'iPhone 17', screen: { text: 1, dark: false, turned: false } })]
];

const SITE = 'http://127.0.0.1:4000';
const button = { css: 'button', text: 'Vai' };

/** What a launch does once its session is there, and a scenario after it. */
async function everything({ device, core, mark }: StandIn) {
	const step = async (name: string, work: () => Promise<unknown>) => {
		mark(name);
		await work().catch((error: unknown) => mark(`failed: ${String(error).split('\n')[0]}`));
	};
	if (core.target.browser === 'firefox') await step('Firefox opens its first page', () => device.openFirefox());
	await step('the first reset', () => device.reset());
	await step('prepare', () => device.prepare());
	await step('open', () => device.open(`${SITE}/page`));
	await step('call', () => device.call('url', []));
	await step('locate', () => device.locate(button));
	await step('press', () => device.press(button));
	await step('fill', () => device.fill({ css: 'input' }, 'ab'));
	await step('the keyboard put away', () => device.keyboard.hide());
	await step('a field left with its keyboard', () => device.fill({ css: 'input' }, 'c'));
	await step('back', () => device.back());
	await step('forward', () => device.forward());
	await step('reload', () => device.reload());
	await step('swipe', () => device.swipe({ x: 100, y: 400 }, { x: 100, y: 200 }));
	await step('screenshot', () => device.screenshot('viewport'));
	await step('the bars measured', () => device.bars.measure());
	await step('the bars folded', () => device.bars.fold());
	await step('turned', () => device.orientation.set(core.state.orientation === 'landscape' ? 'portrait' : 'landscape'));
	await step('press, turned', () => device.press(button));
	await step('dark, and less motion', () => device.apply({ colorScheme: 'dark', reducedMotion: true }));
	await step('what lies over the page', () => device.popups.windows());
	await step('alive', () => device.alive());
	await step('reset after all that', () => device.reset());
	await step('reset', () => device.reset());
	await step('reopen', () => device.reopen(`${SITE}/page`));
	await step('a film begun before the browser dies', async () => device.film?.start('died.mp4'));
	await step('restart', () => device.restart());
	// Left for the close to end and to put back.
	await step('a film begun', async () => device.film?.start('film.mp4'));
	await step('another time zone', () => device.apply({ timeZone: 'Asia/Tokyo' }));
}

// As on GitHub: the Mac is the job's own, whose time zone may be changed, and a recording is left as it is.
const kept = { CI: process.env['CI'], GITHUB_ACTIONS: process.env['GITHUB_ACTIONS'] };
before(() => Object.assign(process.env, { CI: 'true', GITHUB_ACTIONS: 'true' }));
after(() => {
	for (const [name, value] of Object.entries(kept))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

for (const [name, target] of DEVICES)
	test(`the calls to ${name}, in their order`, { timeout: 120_000 }, async (t: TestContext) => {
		const it = standIn(target);
		try {
			await everything(it);
			it.mark('close');
		} finally {
			await it.close();
		}
		sameOrder(t, it.log);
	});
