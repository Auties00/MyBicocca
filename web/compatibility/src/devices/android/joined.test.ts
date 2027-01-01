// How the device's parts hold together: what one of them knows reaches the others as it stands then, a page call has the
// limit it is given, and nothing of a scenario given up, or of a browser that has ended, goes on. Over an emulator, an
// Appium server and a page of the tests' own, with a clock that goes on by what is waited and no more: a test's own
// speed is in none of its times.
import './fixtures/standInAppium.ts';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import timers from 'node:timers/promises';
import { PNG } from 'pngjs';
import { CheckedTarget, type Screen } from '../../config/schema.ts';
import { MARKERS } from '../../page/contract.ts';
import type { Site } from '../../site/contract.ts';
import { Abandoned } from '../device.ts';
import type { AndroidTarget } from './browsers.ts';
import { FakeAndroid, FakeAppium, fakeSite, shortPauses } from './fixtures/fakeEmulator.ts';
import { lease } from '../lease.ts';
import { stopMarkers } from './markers.ts';

const SCREEN: Screen = { text: 1, dark: false, turned: false, navigation: 'threebutton' };
const target = (fields: object, screen = SCREEN) =>
	CheckedTarget.parse({ kind: 'android', runner: 'ubuntu-24.04', id: 'android-test', api: '35', family: 'phone', image: 'playstore', device: 'pixel_5', screens: [screen], ...fields }) as AndroidTarget;
const BUTTON = { css: 'button' };
const PAGE = 'http://127.0.0.1:4002/__ci/blank';

let android: FakeAndroid;
let appium: FakeAppium;
let results: string;
let port = 0;
let launch: typeof import('./launch.ts').launch;
let pauses: () => void;
/** Everything asked, in order. */
let asked: string[];

before(async () => {
	delete process.env.ANDROID_HOME;
	delete process.env.ANDROID_SDK_ROOT;
	const first = new FakeAppium();
	port = await first.listen();
	await first.close();
	process.env.APPIUM_PORT = String(port);
	({ launch } = await import('./launch.ts'));
	pauses = shortPauses();
	const short = timers.setTimeout;
	timers.setTimeout = (async (ms?: number, value?: unknown, options?: object) => {
		await short(ms, undefined, options);
		mock.timers.tick(ms ?? 0);
		return value;
	}) as typeof short;
	syncBuiltinESMExports();
});
after(async () => {
	pauses();
	await stopMarkers();
});
beforeEach(async () => {
	results = await mkdtemp(join(tmpdir(), 'joined-'));
	appium = new FakeAppium();
	await appium.listen(port);
	asked = [];
	mock.timers.enable({ apis: ['Date'], now: Date.now() });
	mock.method(console, 'log', () => {});
	mock.method(console, 'warn', () => {});
});
afterEach(async () => {
	mock.timers.reset();
	mock.restoreAll();
	await appium.close();
	await rm(results, { recursive: true, force: true });
});

/** A screen of 400 by 800 pixels, or on its side, with the marks of a control at its middle where they are painted. */
function picture(marked: boolean, turned: boolean, colour = [245, 245, 245]): Buffer {
	const png = new PNG(turned ? { width: 800, height: 400 } : { width: 400, height: 800 });
	png.data.fill(Buffer.from([...colour, 255]));
	if (marked)
		for (const [i, hex] of MARKERS.entries())
			for (let y = 331 + i * 60; y < 349 + i * 60; y++) for (let x = 185; x < 215; x++) png.data.set([...Buffer.from(hex.slice(1), 'hex'), 255], 4 * (y * png.width + x));
	return PNG.sync.write(png);
}

const node = (pkg: string, id: string, text: string, bounds: string, more = '') => `<node package="${pkg}" class="android.view.View" resource-id="${id && `${pkg}:id/${id}`}" text="${text}" bounds="${bounds}" ${more}/>`;

/**
 * A browser on a phone. Its bar is at the top or the foot; whether the system's tree lists it, how high the page says it
 * is, and what stands on the screen beside it, is for a test to change.
 */
function phone(pkg: string, version: string, api = 35) {
	const state = { bar: 'top' as 'top' | 'bottom', listed: true, folded: false, settings: false, pageHeight: 680, painted: false, black: false, rotation: 0, mode: 'fullscreen', url: PAGE, rows: [] as string[], looks: 0, handles: ['tab-1'], started: () => {} };
	android = new FakeAndroid(api);
	android.packages.set(pkg, { version, running: false });
	android.journal = appium.journal = asked;
	const gecko = pkg === 'org.mozilla.firefox';
	android.picture = () => picture(state.painted, state.rotation % 2 === 1, state.black && !asked.includes('adb      reboot') ? [0, 0, 0] : state.painted ? undefined : [0, 255, 0]);
	android.answer = (line) => {
		if (line === 'dumpsys display') {
			state.rotation = Number(asked.findLast((said) => said.includes(' user_rotation '))?.at(-1) ?? 0);
			return `mDisplayId=0\nmOverrideDisplayInfo=DisplayInfo{"Built-in Screen", rotation ${state.rotation}, state ON}\n`;
		}
		if (line === 'dumpsys activity activities') return `topResumedActivity=ActivityRecord{1f u0 ${pkg}/.Main t9}\n* Task{2a #9 A=10101:${pkg} mode=${state.mode}}\n`;
		if (line.includes('--windowingMode 5')) state.mode = 'freeform';
		if (line === 'cat /proc/net/unix') return '0: 2 0 10000 1 1 1 @com.opera.browser_devtools_remote\n';
		if (line === 'cmd uimode night') return 'Night mode: no\n';
		if (line === 'dumpsys activity service SystemUIService WMShell help') return '  splitscreen\n  desktopmode\n';
		const opened = /^am start .*-d (\S+)/.exec(line)?.[1];
		if (opened) {
			state.url = opened;
			state.started();
		}
		return undefined;
	};
	appium.answer = (request, body) => {
		if (request === 'GET /window/handles') return state.handles;
		if (request === 'POST /elements') return [];
		if (request === 'POST /url') state.url = (JSON.parse(body) as { url: string }).url;
		if (request !== 'GET /source') return undefined;
		const [bar, view] = state.bar === 'top' ? ['[0,24][400,80]', '[0,80][400,760]'] : ['[0,704][400,760]', '[0,24][400,704]'];
		// Away from the page, in the browser's settings.
		const own = state.settings ? '' : (state.folded ? '' : node(pkg, gecko ? 'mozac_browser_toolbar' : 'url_bar', '127.0.0.1', bar)) + `<node package="${pkg}" class="${gecko ? 'GeckoView' : 'android.webkit.WebView'}" bounds="${view}"/>`;
		// Firefox's settings as a start goes through them, all on one screen, which is another at every look.
		const rows = gecko ? (state.folded ? '' : node(pkg, '', 'Altre opzioni', '[300,0][400,20]')) + state.rows.filter((row) => row !== 'Avanti' || state.rotation % 2 === 0).map((row, i) => node(pkg, '', row, `[0,${760 + i * 9}][200,${769 + i * 9}]`, 'checkable="true" checked="true"')).join('') + (state.folded ? '' : node(pkg, '', `look ${++state.looks}`, '[0,0][9,9]')) : '';
		return `<hierarchy rotation="0">${state.listed ? own + rows : node('com.android.systemui', '', '', '[0,0][400,24]')}</hierarchy>`;
	};
	appium.box = { x: 100, y: 350, width: 200, height: 100 };
	const viewport = () => ({ innerWidth: 400, innerHeight: state.pageHeight, devicePixelRatio: 1, visual: { offsetLeft: 0, offsetTop: 0, width: 400, height: state.pageHeight, scale: 1 }, scrollX: 0, scrollY: 0 });
	const page: Record<string, unknown> = {
		asksDesktop: false,
		seek: 'found',
		target: () => ({ rect: appium.box, viewport: viewport() }),
		viewport,
		url: () => state.url,
		paint: () => void (state.painted = true),
		erase: () => void (state.painted = false),
		pressArm: 'page',
		pressSeen: { doc: 'page', click: 'button', away: null, held: 0 },
		appearance: () => ({ dark: false, reducedMotion: asked.findLast((said) => said.includes(' animator_duration_scale '))?.at(-1) === '0' }),
		historyMoves: { outside: 0, own: 0 }
	};
	appium.page = page;
	return { state, page };
}
const start = (which: AndroidTarget, screen = SCREEN, site: Partial<Site> = {}) => launch(which, screen, { site: fakeSite(site), results, cache: results, emulator: android.emulator() });
/** What was asked from here on. */
const since = () => {
	const from = asked.length;
	return (pattern: RegExp) => asked.slice(from).filter((said) => pattern.test(said));
};

/** Firefox's page by the probe: its documents, and the limit each call is given. */
function probed(page: Record<string, unknown>, state: { url: string; started: () => void }) {
	const documents = [{ id: 'own', url: PAGE, connectedAt: Date.now() }];
	const limits: [name: string, ms: number, document: string][] = [];
	const world = { generation: 0 };
	const loaded = () => void documents.splice(0, documents.length, { id: `own-${++world.generation}`, url: state.url, connectedAt: Date.now() });
	state.started = loaded;
	const probe = {
		get generation() {
			return world.generation;
		},
		documents: () => [...documents],
		next: async (than: number, ms: number) => {
			if (world.generation > than) return;
			await timers.setTimeout(ms);
			throw Error('no other document');
		},
		call: async (name: string, args: unknown[], ms: number, id: string) => {
			limits.push([name, ms, id]);
			if (name === 'go' || name === 'loadAgain') {
				if (name === 'go') state.url = String(args[0]);
				loaded();
			}
			const answer = page[name];
			return typeof answer === 'function' ? (answer as () => unknown)() : (answer ?? null);
		}
	};
	return { probe: probe as unknown as Site['probe'], documents, limits };
}
/** Firefox on a phone, started. */
async function firefox(version: string, screen = SCREEN, api = 35, more: object = {}) {
	const { state, page } = phone('org.mozilla.firefox', version, api);
	state.rows = ['Impostazioni', 'Accessibilità', 'Ridimensiona automaticamente i caratteri', 'Avanti'];
	const through = probed(page, state);
	const device = await start(target({ browser: 'firefox', browserVersion: version.split('.')[0], api: String(api), image: 'google_apis', ...more }, screen), screen, { probe: through.probe });
	return { device, state, page, through };
}

const CHROME = target({ browser: 'chrome', chrome: 'pinned' });
/** The limit each page call was given through Appium, in ms, in order. */
const limits = () =>
	asked.flatMap((said, i) => {
		const call = /^session {2}POST \/execute\/sync .*"args":\["(\w+)"/.exec(said)?.[1];
		const ms = /"script":(\d+)/.exec(asked[i - 1] ?? '')?.[1];
		return call && ms ? [[call, Number(ms)] as const] : [];
	});

test('a page call has the limit it is given, through the driver and through the probe', async () => {
	phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	const from = limits().length;
	await device.press(BUTTON);
	await device.swipe({ x: 1, y: 2 }, { x: 1, y: 1 });
	await device.call('url', [], { timeout: 7000 });
	assert.deepEqual(limits().slice(from), [['seek', 30_000], ['target', 30_000], ['paint', 30_000], ['erase', 30_000], ['target', 30_000], ['aimed', 30_000], ['pressArm', 5000], ['pressSeen', 2000], ['lastGesture', 5000], ['url', 7000]]);
	await device.close();

	const { device: second, through } = await firefox('162.0.1');
	through.limits.length = 0;
	await second.call('url', []);
	await second.call('url', [], { timeout: 7000 });
	assert.deepEqual(through.limits.map(([name, ms]) => [name, ms]), [['url', 30_000], ['url', 7000]]);
	await second.close();
});

test("the one session is in the page's context for a page call and in the native one for the screen, and changes only between them", async () => {
	phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	await device.call('url', []);
	const asks = since();
	for (let i = 0; i < 2; i++) {
		await device.bars!.measure();
		await device.bars!.measure();
		await device.call('url', []);
		await device.call('url', []);
	}
	assert.deepEqual(
		asks(/POST \/context /).map((said) => /"name":"(\w+)"/.exec(said)?.[1]),
		['NATIVE_APP', 'CHROMIUM', 'NATIVE_APP', 'CHROMIUM']
	);
	await device.close();
});

test("where the browser's bar was moved to is known to what scrolls the page and to what finds it on the screen", async () => {
	const { device, state } = await firefox('128.0.3', { ...SCREEN, bars: 'top' });
	await device.apply!({ reducedMotion: true });
	// At the top an older Firefox's bar lies over the page, by what the page says of its height: a finger's scroll ends it.
	state.pageHeight = 620;
	let asks = since();
	await device.open(PAGE);
	assert.ok(asks(/input swipe/).length > 0);
	// Left out of the system's tree, the page is swiped where it stood last, with the bar where it is.
	await device.bars!.fold();
	state.listed = false;
	asks = since();
	await device.bars!.fold();
	assert.equal(asks(/input swipe/).length, 1);
	state.listed = true;

	state.bar = 'bottom';
	await device.bars!.place!('bottom');
	asks = since();
	await device.open(PAGE);
	assert.deepEqual(asks(/input swipe/), [], 'the same height is no bar over the page where the bar is at the foot');
	state.listed = false;
	await assert.rejects(device.bars!.fold(), /No page view on screen to swipe/, 'where it stood with the bar at the top is not where it stands');
	state.listed = true;
	await device.close();
});

test("where no target names the bar's place, the screen does, and is asked again after a boot", async () => {
	const { device, state } = await firefox('128.0.3');
	await device.apply!({ reducedMotion: true });
	state.pageHeight = 620;
	let asks = since();
	await device.open(PAGE);
	assert.ok(asks(/input swipe/).length > 0, 'at the top it lies over the page');
	state.black = true;
	await device.restart();
	assert.ok(asks(/^adb {6}reboot$/).length > 0);
	state.bar = 'bottom';
	await device.apply!({ reducedMotion: true });
	asks = since();
	await device.open(PAGE);
	assert.deepEqual(asks(/input swipe/), [], 'at the foot it does not');
	await device.close();
});

test('with the bar folded away over a page that has nothing to scroll, the page loads itself again', async () => {
	const { device, state, through } = await firefox('128.0.3');
	state.folded = true;
	const asks = since();
	await device.reload();
	const swipes = asks(/input swipe/).map((said) => said.split(' ').slice(-5).map(Number));
	assert.ok(swipes.length > 0);
	assert.ok(swipes.every(([, from, , to]) => to! < from!), 'up alone: down from the top Firefox would load the page again');
	assert.deepEqual(through.limits.filter(([name]) => name === 'loadAgain').map(([, ms]) => ms), [10_000]);
	assert.match(device.actionNotes!().join(), /the menu was out of reach, its bar folded away/);
	await device.close();
});

test('a keyboard Firefox loses between two fields is brought by a second tap, five times at most, and never where the suite put it away', async () => {
	const { device, page } = await firefox('162.0.1', SCREEN, 29);
	Object.assign(page, { inSignIn: true, written: 'segreta' });
	const field = { css: 'input[type=password]' };
	const answer = android.answer!;
	let taps = 0;
	// Up before each tap to the field: gone at the first, and there again at the second.
	android.answer = (line) => (line.startsWith('input tap') && (android.keyboardUp = ++taps % 2 === 0), answer(line));
	for (let time = 1; time <= 5; time++) {
		android.keyboardUp = true;
		await device.fill(field, 'segreta');
		assert.match(device.actionNotes!().join(), new RegExp(`Firefox lost the keyboard .*a second one brought it \\(${time} of at most 5`));
	}
	assert.equal(taps, 10);
	android.keyboardUp = true;
	await assert.rejects(device.fill(field, 'segreta'), /no keyboard came up for the field/, 'the sixth is something else');
	assert.equal(taps, 11);
	await device.close();

	// The control under the keyboard: put away for it by the suite, and no keyboard after the tap.
	const second = await firefox('162.0.1', SCREEN, 29);
	Object.assign(second.page, { inSignIn: true, paint: () => void (second.state.painted = !android.keyboardUp) });
	android.keys.set('4', () => (android.keyboardUp = false));
	android.keyboardUp = true;
	const asks = since();
	await assert.rejects(second.device.fill(field, 'segreta'), /no keyboard came up for the field/);
	assert.deepEqual([asks(/input keyevent 4$/).length, asks(/input tap/).length], [1, 1]);
	await second.device.close();
});

test("Firefox started again has its settings visited before the next scenario, once; where that fails, once more and no further", async () => {
	const { device, state } = await firefox('162.0.1');
	const answer = android.answer!;
	let opens = true;
	let visits = 0;
	// Its settings, by the row that leads to them, and Back.
	android.answer = (line) => (/^input tap 100 76[45]$/.test(line) && (visits++, (state.settings = opens)), answer(line));
	android.keys.set('4', () => (state.settings = false));
	const visited = async () => {
		const before = visits;
		await device.reset();
		return [visits - before, device.resetNotes!().filter((note) => note.includes('its bar may stay fixed')).length];
	};
	assert.deepEqual(await visited(), [0, 0], 'the first start placed the bar there');
	await device.restart();
	assert.deepEqual(await visited(), [1, 0]);
	assert.deepEqual(await visited(), [0, 0]);
	opens = false;
	await device.reopen(PAGE);
	assert.deepEqual([await visited(), await visited(), await visited()], [[1, 1], [1, 1], [0, 0]]);
	await device.reopen(PAGE);
	assert.deepEqual([await visited(), await visited()], [[1, 1], [1, 1]], 'as often after the next start');
	await device.close();
});

test("a control with no mark on the screen gets a finger's scroll where Firefox took the page back by its toolbar, and no further", async () => {
	const tablet = { family: 'tablet', device: 'pixel_tablet' };
	for (const [more, back, scrolled] of [[{}, 60, true], [{}, 122, false], [tablet, 122, true], [tablet, 140, false], [tablet, 2, false]] as const) {
		const { device, state, page } = await firefox('162.0.1', SCREEN, 35, more);
		const answer = android.answer!;
		let folded = false;
		// Under the app's own bar until a finger has folded Firefox's, which gives the page its room.
		android.answer = (line) => (/^input swipe/.test(line) && ((folded = true), (state.pageHeight = 680)), answer(line));
		android.picture = () => picture(state.painted && folded, false);
		state.pageHeight = 600;
		page.onePlaceStill = () => (folded ? null : { still: true, from: 387, to: 387 - back, ms: 300 });
		const pressed = device.press(BUTTON);
		if (scrolled) await pressed;
		else await assert.rejects(pressed, /no marker on the 400×800 screen/);
		assert.equal(folded, scrolled, `${JSON.stringify(more)}, ${back} px`);
		await device.close();
	}
});

test("a new tab is told from a page of the browser's own by the socket the browser was found on", async () => {
	const { state } = phone('com.opera.browser', '105.1.5290.92006');
	appium.contexts = ['NATIVE_APP', 'WEBVIEW_com.opera.browser'];
	// Its tabs have numbers there; a page in no tab goes by the driver's handle.
	android.devtools = () => [{ type: 'page', id: '7' }, { type: 'page', id: 'own-page' }];
	const device = await start(target({ browser: 'opera' }));
	state.handles = ['tab-1', 'own-page', 'tab-2'];
	const tab = await device.opened!();
	const asks = since();
	await tab.call('url', []);
	assert.deepEqual(asks(/\/window /), [], 'the driver is on the new tab');
	assert.equal(asked.findLast((said) => said.includes('POST /window ')), 'session  POST /window {"handle":"tab-2"}');
	await device.close();
});

test('a tab the page opens by its own click is looked for from that click on', async () => {
	const { device, through } = await firefox('162.0.1');
	await device.press(BUTTON);
	// Connected after the press, long before the click: another one's.
	through.documents.push({ id: 'before', url: PAGE, connectedAt: Date.now() });
	mock.timers.tick(1300);
	await device.call('click', ['a']);
	through.documents.push({ id: 'after', url: PAGE, connectedAt: Date.now() });
	const tab = await device.opened!();
	await tab.call('url', []);
	assert.equal(through.limits.at(-1)?.[2], 'after');
	await device.close();
});

test('after a boot nothing counts as set that the boot took away', async () => {
	const open: Screen = { ...SCREEN, posture: 'open' };
	const { state } = phone('com.android.chrome', '159.0.8154.112');
	const answer = android.answer!;
	android.answer = (line) => (line === 'cmd device_state state' ? 'OPENED' : answer(line));
	const device = await start(target({ browser: 'chrome', chrome: 'pinned', family: 'foldable', device: 'pixel_fold' }, open), open);
	await device.apply!({ reducedMotion: true });
	await device.windowing!.set('freeform');
	state.black = true;
	await device.restart();
	assert.ok(asked.includes('adb      reboot'));

	let asks = since();
	await device.windowing!.set('full');
	assert.deepEqual(asks(/am start/), [], 'it is full screen');
	asks = since();
	await device.apply!({ reducedMotion: true });
	assert.deepEqual(asks(/animator_duration_scale/), ['adb      settings put global animator_duration_scale 0']);
	await device.close();
});

test('reduced motion stays as it was set over a restart without a boot, and is known to', async () => {
	phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	await device.apply!({ reducedMotion: true });
	const asks = since();
	await device.restart();
	await device.apply!({ reducedMotion: true });
	assert.ok(!asked.includes('adb      reboot'));
	assert.deepEqual(asks(/animator_duration_scale/), [], 'left alone, and not set again');
	await device.apply!({ reducedMotion: false });
	assert.deepEqual(asks(/animator_duration_scale/), ['adb      settings put global animator_duration_scale 1']);
	await device.close();
});

test("the browser's menu is looked at once more upright where the screen was turned on its side", async () => {
	const { device, page } = await firefox('162.0.1');
	page.historyMoves = () => ({ outside: asked.filter((said) => /input tap/.test(said)).length, own: 0 });
	await device.orientation!.set('landscape');
	const asks = since();
	await device.forward();
	assert.deepEqual(asks(/ user_rotation /).map((said) => said.at(-1)), ['0', '1'], 'upright for the menu, and back');
	await device.close();
});

test('a scenario given up presses nothing more, nor does a tab it opened', async () => {
	const { state, page } = phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	const leased = lease(device);
	state.handles = ['tab-1', 'tab-2'];
	const tab = await leased.opened!();
	page.aimed = () => void leased.abandon();
	const asks = since();
	await assert.rejects(leased.press(BUTTON), Abandoned);
	assert.deepEqual(asks(/input tap/), []);
	const then = since();
	await assert.rejects(tab.call('url', []), Abandoned);
	await assert.rejects(leased.reset(), Abandoned);
	assert.deepEqual(then(/./), [], 'nothing is asked any more');
	page.aimed = null;
	await device.press(BUTTON);
	assert.equal(asks(/input tap/).length, 1, 'the next scenario presses');
	await device.close();
});

test('what a scenario given up still has waiting for its turn is not sent', async () => {
	const { state, page } = phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	const leased = lease(device);
	let answer = (_: string) => {};
	page.url = () => new Promise((done) => (answer = done));
	const asks = since();
	const first = device.call('url', []);
	const waiting = assert.rejects(leased.call('viewport', []), Abandoned);
	while (asks(/"url"/).length === 0) await new Promise(setImmediate);
	leased.abandon();
	answer(state.url);
	assert.equal(await first, state.url);
	await waiting;
	assert.deepEqual(asks(/"viewport"/), []);
	await device.close();
});

test('a browser started again: the old session ended and the browser stopped first, and nothing queued for it goes on', async () => {
	const { state, page } = phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	/** The steps of a start that stand for it, in order. */
	const steps = (asks: ReturnType<typeof since>) => asks(/DELETE \/ |force-stop|android.intent.action.VIEW|POST \/session /).map((said) => /DELETE|force-stop|VIEW|POST/.exec(said)![0]);
	for (const again of [() => device.restart(), () => device.reopen(PAGE)]) {
		const asks = since();
		// The first is under way until the session ends, the second waits for its turn behind it.
		page.url = async () => {
			while (asks(/DELETE/).length === 0) await new Promise(setImmediate);
			return state.url;
		};
		const queued = Promise.allSettled([device.call('url', []), device.call('url', [])]);
		const started = again();
		const ends = await queued;
		page.url = () => state.url;
		await started;
		assert.deepEqual(steps(asks), ['DELETE', 'force-stop', 'VIEW', 'POST']);
		assert.match(String(ends.map((end) => (end.status === 'rejected' ? (end.reason as Error).message : 'answered')).at(-1)), /The session this command was for has ended/);
	}
	const asks = since();
	await device.close();
	assert.deepEqual(steps(asks), ['DELETE', 'force-stop']);
	const then = since();
	await assert.rejects(device.call('url', []), /The browser is not running/);
	assert.deepEqual(then(/./), []);
	assert.equal(appium.open.size, 0);
});

test('a command that hangs in a session that has ended holds up nothing of the next one', { timeout: 20_000 }, async () => {
	const { state, page } = phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	page.url = () => new Promise(() => {});
	const asks = since();
	const hung = device.call('url', []).catch(() => {});
	while (asks(/"url"/).length === 0) await new Promise(setImmediate);
	page.url = () => state.url;
	await device.restart();
	assert.equal(await device.call('url', []), state.url);
	await device.close();
	await appium.close();
	await appium.listen(port);
	await hung;
});

test("between scenarios the driver is put on the device's own tab, wherever it is thought to be", async () => {
	phone('com.android.chrome', '159.0.8154.112');
	const device = await start(CHROME);
	await device.call('url', []);
	const asks = since();
	await device.call('url', []);
	assert.deepEqual(asks(/POST \/window /), [], 'it is on it');
	await device.closeOpened!();
	assert.deepEqual(asks(/POST \/window /), ['session  POST /window {"handle":"tab-1"}']);
	await device.close();
});
