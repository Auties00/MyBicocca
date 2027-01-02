// What an iOS device must do in a certain order or not at all: starting, stopping and being given up, over a simulator
// that is not there (fixtures/standIn.ts). The comments in starts.ts and device.ts say which fault each step is for.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it, mock } from 'node:test';
import { lease } from '../../core/lease.ts';
import { Abandoned, DeviceDied, NotPressable, type Device } from '../device.ts';
import { filmStart } from './film.ts';
import { NotListed } from './firefoxOpen.ts';
import { standIn, type StandIn } from './fixtures/standIn.ts';
import type { IosTarget } from './versions.ts';

const SITE = 'http://127.0.0.1:4000';
const button = { css: 'button', text: 'Vai' };
const target = { kind: 'ios', id: 'stand-in', runner: 'macos-15', reportOnly: false, browser: 'safari', version: '18.6', family: 'phone', device: 'iPhone 16', screen: { text: 1, dark: false, turned: false, bars: 'bottom' } } as IosTarget;

// As on GitHub: the Mac is the job's own, whose time zone may be changed.
const kept = { CI: process.env['CI'], GITHUB_ACTIONS: process.env['GITHUB_ACTIONS'] };
before(() => Object.assign(process.env, { CI: 'true', GITHUB_ACTIONS: 'true' }));
after(() => {
	for (const [name, value] of Object.entries(kept))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

/** A test over a device on its blank page. */
const on = (work: (it: StandIn) => Promise<void>, of = target) => async () => {
	const it = standIn(of);
	try {
		await it.device.reset();
		it.log.length = 0;
		await work(it);
	} finally {
		await it.close();
	}
};
/** Each of these is in the log, the first of them first, and so on. */
function inOrder(log: string[], ...calls: string[]) {
	let from = 0;
	for (const call of calls) {
		const at = log.findIndex((line, i) => i >= from && line.includes(call));
		assert.ok(at >= 0, `no "${call}" ${from ? `after "${log[from - 1]}"` : ''} in\n${log.join('\n')}`);
		from = at + 1;
	}
}
const times = (log: string[], call: string) => log.filter((line) => line.includes(call)).length;

describe('a restart', () => {
	it('ends the film, the session and its server before the simulator boots, and prepares a browser already put back', on(async ({ device, log, mark }) => {
		await device.film!.start('film.mp4');
		const { reset, prepare } = device;
		device.reset = () => (mark('reset'), reset.call(device));
		device.prepare = () => (mark('prepare'), prepare.call(device));
		await device.restart();
		inOrder(log, 'the film is ended', 'deleteSession()', 'Appium ended', 'simctl shutdown', 'simctl boot', 'a session', 'getOrientation()', '-- reset', '-- prepare');
	}));

	it('takes the screen and its scale anew, and how the device is held', on(async ({ device, core, log }) => {
		await device.frame();
		Object.assign(core.state, { orientation: 'landscape' });
		core.scale = 3;
		device.reset = async () => assert.equal(core.state.orientation, 'portrait');
		await device.restart();
		inOrder(log, 'a session', 'mobile: deviceScreenInfo');
		assert.equal(core.scale, 1);
	}));

	it('still knows of less motion, which a reboot keeps, and puts it back', on(async ({ device }) => {
		await device.apply({ reducedMotion: true });
		assert.equal((await device.sees()).reducedMotion, true);
		await device.restart();
		assert.equal((await device.sees()).reducedMotion, false);
	}));

	it('that finds the browser gone again says so, and one of a scenario given up does nothing', on(async ({ device, core, log }) => {
		const scenario = device.lease();
		scenario.abandon();
		await assert.rejects(scenario.restart(), Abandoned);
		assert.deepEqual(log, []);
		const { session } = core;
		core.session = async () => {
			throw Error('connect ECONNREFUSED 127.0.0.1:4723');
		};
		await assert.rejects(device.restart(), DeviceDied);
		core.session = session;
	}));
});

it('a close ends the film and puts the Mac’s time zone back before the session and its server end', async () => {
	const it = standIn(target);
	try {
		await it.device.reset();
		await it.device.apply({ timeZone: 'Asia/Tokyo' });
		await it.device.film!.start('film.mp4');
		it.mark('close');
	} finally {
		await it.close();
	}
	inOrder(it.log, '-- close', 'the film is ended', '-settimezone UTC', 'deleteSession()', 'Appium ended');
});

it('a browser opened afresh has no old tab and no old place of the page, and is used once its page is ready', on(async ({ device, core, log, mark }) => {
	assert.ok(core.mappings.size > 0);
	const { ready } = device;
	device.ready = (...args) => (mark('waits for the page'), ready.apply(device, args));
	await device.reopen(`${SITE}/page`);
	inOrder(log, 'simctl terminate', 'SafariTabs.db', `simctl openurl UDID ${SITE}/page`, '-- waits for the page', 'DOC()');
	assert.equal(core.mappings.size, 0);
}));

describe('a reset', () => {
	it('closes what lies over the page and puts the keyboard away before it opens the blank page', on(async ({ device, log }) => {
		await device.open(`${SITE}/page`);
		await device.fill({ css: 'input' }, 'a');
		assert.equal(await device.keyboard.shown(), true);
		log.length = 0;
		await device.reset();
		inOrder(log, 'XCUIElementTypeAlert', 'hideKeyboard()', 'navigateTo(');
	}));

	it('closes the installed app that a scenario given up left open', on(async ({ device, core, log, mark }) => {
		const { within, abandon } = lease({});
		core.installed = within(() => device.sibling({ ...device.info }, () => true, undefined, async () => mark('the app closed')));
		abandon('given up');
		await device.lease().reset();
		inOrder(log, '-- the app closed', 'navigateTo(');
		core.installed = undefined;
	}));

	it('measures where the page stands once for each shape of it', on(async ({ device, core, log }) => {
		await device.reset();
		assert.equal(times(log, 'mobile: calibrate'), 0);
		core.mappings.clear();
		await device.reset();
		assert.equal(times(log, 'mobile: calibrate'), 1);
	}));
});

describe('a scenario given up', () => {
	it('takes no picture of the screen', on(async ({ device, log }) => {
		const { within, abandon } = lease({});
		await within(async () => {
			// In the words the device's lease has, which are not a picture that took too long.
			abandon('This scenario timed out: its device was abandoned');
			const said = mock.method(console, 'log', () => {});
			await assert.rejects(device.frame(), Abandoned);
			said.mock.restore();
			assert.equal(said.mock.callCount(), 0);
		});
		assert.deepEqual(log, []);
	}));

	it('gives the simulator no command and starts no film', on(async ({ device, core, log }) => {
		const { within, abandon } = lease({});
		await within(async () => {
			abandon('given up');
			await assert.rejects(async () => device.sim().terminateApp(core.bundle), Abandoned);
			await assert.rejects(filmStart(device, 'late.mp4'), Abandoned);
		});
		assert.deepEqual(log, []);
		assert.equal(core.film, undefined);
	}));

	it('ends with the tabs it opened', on(async ({ device, core, log }) => {
		const { browser } = core;
		core.before = new Set(['NATIVE_APP', 'WEBVIEW_1.1']);
		const both = [{ id: 'NATIVE_APP' }, ...['1.1', '1.2'].map((id) => ({ id: `WEBVIEW_${id}`, url: `${SITE}/tab`, title: '' }))];
		core.browser = new Proxy(browser, { get: (own, key) => (key === 'getAppiumContexts' ? async () => both : Reflect.get(own, key)) as unknown });
		const scenario = device.lease();
		const tab = await scenario.opened!();
		log.length = 0;
		scenario.abandon();
		await assert.rejects(tab.call('url', []), Abandoned);
		await assert.rejects(tab.close(), Abandoned);
		assert.deepEqual(log, []);
		core.browser = browser;
	}));

	it('as does a question whether the browser lives, once it was late', on(async ({ device, core, log }) => {
		await device.doc();
		const { browser } = core;
		let late!: (error: Error) => void;
		core.browser = new Proxy(browser, {
			get: (own, key) => (key === 'execute' ? () => new Promise((_, no) => (late = no)) : Reflect.get(own, key)) as unknown
		});
		assert.equal(await device.alive(), false);
		core.browser = browser;
		log.length = 0;
		// Lost with its context, which would have been looked for again.
		late(Error('no such context'));
		for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate);
		assert.deepEqual(log, []);
	}));
});

describe('what the views of one session know', () => {
	it('what the device did of its own is told of the scenario it did it in', on(async ({ device }) => {
		const [one, next] = [device.lease(), device.lease()] as Device[] as (typeof device)[];
		one!.acted.push('pressed once more');
		assert.deepEqual([one!.acted, next!.acted, device.acted], [['pressed once more'], [], []]);
	}));

	it('a lease of a tab is of that tab, and one read through its opener navigates nowhere', on(async ({ device }) => {
		const tab = device.sibling({ ...device.info }, () => true, undefined, async () => {}) as typeof device;
		tab.tab = 'WEBVIEW_1.2';
		assert.equal((tab.lease() as Device as typeof device).tab, 'WEBVIEW_1.2');
		const through = device.throughOpener(async () => {});
		for (const view of [through, through.lease()]) await assert.rejects(view.open(`${SITE}/page`), /does not list this tab/);
	}));

	it('the driver is sent out of the page once, and back into it once', on(async ({ device, log }) => {
		for (let i = 0; i < 2; i++) await device.toNative();
		for (let i = 0; i < 2; i++) await device.toWeb();
		assert.deepEqual(log.filter((line) => line.startsWith('switchAppiumContext')), ['switchAppiumContext("NATIVE_APP")', 'switchAppiumContext("WEBVIEW_1.1")']);
	}));

	it('a page not listed in time is no death where the caller only asked, and keeps no evidence', on(async ({ device, core }) => {
		core.context = undefined;
		core.page = () => false;
		device.inspectorEvidence = async () => assert.fail('evidence kept');
		await assert.rejects(device.toWeb(2000, true), NotListed);
	}));

	it('where the page stands is kept by how the device is held, and an estimate never for a measurement', on(async ({ device, core }) => {
		const viewport = await device.viewport();
		const upright = device.mappingKey(viewport);
		core.mappings.clear();
		await device.mapping(viewport);
		assert.deepEqual([core.mappings.has(upright), core.mappings.calibrated.has(upright)], [true, false]);
		assert.deepEqual(core.screens.get('portrait'), { width: 390, height: 844 });
		core.state.orientation = 'landscape';
		assert.notEqual(device.mappingKey(viewport), upright);
		core.state.orientation = 'portrait';
	}));
});

it('a press notes the web views there, and the room the keyboard left, before its tap', on(async ({ device, core, log, mark }) => {
	await device.open(`${SITE}/page`);
	core.before = undefined;
	Object.assign(core, { sheetKeys: { beforeTap: () => mark(`before the tap, with ${[...(core.before ?? [])].join(' ')}`), driverSees: () => {}, shown: () => ({ up: false }) } });
	await device.press(button);
	inOrder(log, '-- before the tap, with NATIVE_APP WEBVIEW_1.1', 'mobile: tap');
}));

it('a control missing at the first press and found at the second: its tap, lost by Safari as its bar shrank, is made once more', on(async ({ device, core, log }) => {
	await device.open(`${SITE}/page`);
	core.firstTap.placed('bottom', 'compact');
	let there = false;
	/** The finger down and up on the control, and no click. */
	const lost = { doc: 'armed', down: 'button', downOnControl: true, up: 'button', cancelled: false, click: null, away: null, stillFor: 9999, movedAfter: null, twoPlaces: null, prevented: false, held: 0 };
	const { call } = device;
	device.call = (async (name: string, ...rest: never[]) => {
		if (name === 'seek' && !there) return 'missing';
		if (name === 'pressSeen' && times(log, 'mobile: tap') < 2) return lost;
		return Reflect.apply(call, device, [name, ...rest]) as unknown;
	}) as typeof call;
	log.length = 0;
	await assert.rejects(device.press(button), (error) => error instanceof NotPressable && error.why === 'missing');
	assert.equal(times(log, 'mobile: tap'), 0);
	there = true;
	await device.press(button);
	assert.equal(times(log, 'mobile: tap'), 2);
	assert.match(device.acted.join('\n'), /gave no click to the first tap after its bar first went to compact .*: tapped once more/);
	assert.equal(core.firstTap.take(), false, 'used up by its tap');
}, { ...target, version: '26.5' } as IosTarget));

it('Safari has the camera refused before any scenario, where it does not refuse it yet', on(async ({ device, core }) => {
	const camera = (sql: string) => {
		const db = new DatabaseSync(join(core.results, 'PerSitePreferences.db'));
		try {
			return db.prepare(sql).all().map((row) => row['default_value']);
		} finally {
			db.close();
		}
	};
	const denied = camera('SELECT default_value FROM default_preferences');
	camera('UPDATE default_preferences SET default_value = 0');
	await device.prepare();
	assert.deepEqual(camera('SELECT default_value FROM default_preferences'), denied);
}));
