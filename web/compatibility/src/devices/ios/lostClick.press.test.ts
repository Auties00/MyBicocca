import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { shot } from './fixtures/shot.ts';
import { MARKERS } from '../../page/contract.ts';
import { IosDevice } from './device.ts';
import { MARKED_FOCUSED } from './scripts.ts';

/** The real press(), its page and simulator stood in for; `page` keeps the record press.ts keeps. */
function make(taps: ((page: any, n: number) => void)[], opts: any = {}) {
	const page: any = { seen: null, handled: 0, changed: false };
	const arm = () => (page.seen = { doc: 'd', down: null, downOnControl: null, up: null, cancelled: false, click: null, away: null, stillFor: 9999, movedAfter: null, twoPlaces: null, prevented: false, mouseBeforeUp: false, held: 0 });
	page.click = () => { page.handled++; if (page.seen && page.seen.click === null) page.seen.click = 'button "Paga"'; page.changed = true; };
	page.lost = () => { Object.assign(page.seen, { down: 'button "Paga"', up: 'button "Paga"', downOnControl: true, mouseBeforeUp: true }); page.changed = false; };
	const d: any = Object.create(IosDevice.prototype);
	Object.defineProperty(d, 'losesTabs', { value: false });
	let n = 0, marks = 0, asks = 0;
	Object.assign(d, {
		acted: [], happened: [], info: { system: opts.system ?? 'iOS 26.0' }, through: false,
		core: { firstTap: { take: () => !!opts.firstTap }, lostClicks: opts.used ?? 0, lostFingers: 0, sim: { version: '26.0' } },
		guard: (_: string, w: any) => w(), snapshot: async () => {}, viewport: async () => ({ visual: { height: opts.height?.(n) ?? 700 } }),
		mark: async () => { marks++; opts.onMark?.(page, marks); return { at: { x: 1, y: 1 }, scale: 1 }; },
		script: async (source: string) => (source === MARKED_FOCUSED ? opts.focused === 'before' || (!!opts.focused && n > 0) : {}), keyboardShown: async () => !!opts.keyboard, frame: async () => { if (opts.screen) return shot(opts.screen); throw Error('pressed'); },
		driver: { execute: async () => { if (n >= 4) throw Error('tapped without end'); taps[Math.min(n, taps.length - 1)]!(page, ++n); } },
		call: async (f: string) => {
			if (f === 'pressArm') { arm(); return 'd'; }
			if (f === 'pressSeen') { asks++; if (opts.fail?.(page, asks)) throw Error('channel'); return page.seen && { ...page.seen, ...(page.seen.mouseBeforeUp ? { changedSinceMouseUp: page.changed } : {}) }; }
			throw Error(f);
		}
	});
	return { d, page, taps: () => n, run: () => d.press({ css: '#pay' }).then(() => 'ok', (e: Error) => (e.message === 'pressed' ? 'ok' : e.message)) };
}
const click = (p: any) => { Object.assign(p.seen, { down: 'button "Paga"', up: 'button "Paga"', downOnControl: true }); p.click(); };
const lost = (p: any) => p.lost();

test('the sign, then a click: two taps, handled once', async () => {
	const m = make([lost, click]);
	assert.equal(await m.run(), 'ok'); assert.deepEqual([m.taps(), m.page.handled, m.d.core.lostClicks, m.d.acted.length], [2, 1, 1, 1]);
	assert.deepEqual(m.d.events(), [{ event: 'pressed-again', why: 'lost-click' }]);
});
test('lost twice: red after two taps', async () => {
	const m = make([lost, lost]);
	assert.match(await m.run(), /no click reached/); assert.deepEqual([m.taps(), m.d.core.lostClicks], [2, 1]);
});
test('elsewhere first, then the sign: red after two taps', async () => {
	const m = make([(p) => { click(p); p.seen.away = 'main'; p.seen.stillFor = 10; }, lost]);
	assert.match(await m.run(), /no click reached/); assert.equal(m.taps(), 2);
});
test('the count used up: red after one tap', async () => {
	const m = make([lost, click], { used: 3 });
	assert.match(await m.run(), /no click reached/); assert.equal(m.taps(), 1);
});
test('the record cannot be read again: one tap', async () => {
	let gone = false;
	const m = make([lost, click], { fail: () => gone });
	setTimeout(() => (gone = true), 4900);
	const r = await m.run(); assert.equal(m.taps(), 1, r);
});
test('no click, but the field has the focus and its keyboard changed the page: pressed, one tap, said and counted', async () => {
	const changed = (p: any) => { p.lost(); p.changed = true; };
	const m = make([changed, click], { focused: true });
	assert.equal(await m.run(), 'ok'); assert.deepEqual([m.taps(), m.d.core.lostClicks], [1, 1]);
	assert.match(m.d.acted.join('\n'), /the field has the focus: pressed \(1 of/);
	// Without the focus, with one it had before, without the sign, or past the count it stays red.
	for (const [taps, opts] of [[changed, {}], [changed, { focused: 'before' }], [(p: any) => { changed(p); p.seen.mouseBeforeUp = false; }, { focused: true }], [changed, { focused: true, used: 3 }]] as const) {
		const red = make([taps, click], opts);
		assert.match(await red.run(), /no click reached/); assert.equal(red.taps(), 1);
	}
});
test('the first click comes while the control is marked again: no second tap, handled once, said and not counted', async () => {
	const m = make([lost, click], { onMark: (p: any, k: number) => k === 2 && p.click() });
	const r = await m.run();
	assert.deepEqual([r, m.page.handled, m.taps(), m.d.core.lostClicks], ['ok', 1, 1, 0], `handled ${m.page.handled} times, ${m.taps()} taps, ended ${r}`);
	assert.match(m.d.acted.join('\n'), /its click came as the control was marked again: no second press made/);
	assert.deepEqual(m.d.events(), []);
});
test('the first-tap rule leaves a press with the sign to the lost-click rule: the page changed, so one tap and red', async () => {
	const m = make([(p) => { p.lost(); p.changed = true; }, click], { firstTap: true });
	const r = await m.run(); assert.equal(m.taps(), 1, `${m.taps()} taps, ended ${r}, counted ${m.d.core.lostClicks}`);
});
test('the first click opened a new document while the control was marked again: no second tap', async () => {
	const m = make([lost, click], { onMark: (p: any, k: number) => k === 2 && (p.seen = null) });
	const r = await m.run();
	assert.deepEqual([r, m.taps(), m.d.core.lostClicks], ['ok', 1, 0]);
	assert.match(m.d.acted.join('\n'), /no second press made/);
});

/** The finger down on the control and up on it, no click, and nothing of the mouse before the lift. */
const dropped = (p: any) => Object.assign(p.seen, { down: 'button "Paga"', up: 'button "Paga"', downOnControl: true });

test("the first tap after Safari's bar first went to compact, its click lost: tapped once more, and said", async () => {
	const m = make([dropped, click], { firstTap: true });
	assert.equal(await m.run(), 'ok');
	assert.deepEqual([m.taps(), m.page.handled, m.d.core.lostClicks, m.d.acted.length], [2, 1, 0, 1]);
	assert.match(m.d.acted[0], /Safari on iOS 26\.0 gave no click to the first tap after its bar first went to compact .*: tapped once more/);
	assert.deepEqual(m.d.events(), [{ event: 'pressed-again', why: 'lost-click' }]);
});
test('no such tap is made again: none armed, lost twice, the keyboard up, or a finger down on a layer over the control', async () => {
	for (const [what, taps, opts, times] of [
		['none armed', [dropped, click], {}, 1],
		['lost twice', [dropped, dropped], { firstTap: true }, 2],
		['the keyboard up', [dropped, click], { firstTap: true, keyboard: true }, 1],
		['a layer', [(p: any) => { dropped(p); p.seen.downOnControl = false; }, click], { firstTap: true }, 1]
	] as const) {
		const m = make([...taps], opts);
		assert.match(await m.run(), /no click reached/, what);
		assert.equal(m.taps(), times, what);
	}
});

/** A tap no finger of which reaches the page. */
const nothing = () => {};

test('a tap Safari took to bring its bars back, the page lower after it: pressed once more where the control now stands, and said', async () => {
	const m = make([nothing, click], { height: (taps: number) => (taps ? 620 : 700) });
	assert.equal(await m.run(), 'ok');
	assert.deepEqual([m.taps(), m.page.handled, m.d.acted.length], [2, 1, 1]);
	assert.match(m.d.acted[0], /the finger never reached the page: the page's visible height changed \(700 px, then 620\): .*: pressed once more where the control now stands/);
	assert.deepEqual(m.d.events(), [{ event: 'pressed-again', why: 'moved' }]);
});
test('a tap that never reached the page is not made again where its height stayed, nor a third time', async () => {
	const still = make([nothing, click]);
	assert.match(await still.run(), /the finger never reached the page in \d+ s/);
	assert.equal(still.taps(), 1);
	const twice = make([nothing, nothing], { height: (taps: number) => 700 - 80 * taps });
	assert.match(await twice.run(), /the finger never reached the page: the page's visible height changed/);
	assert.equal(twice.taps(), 2);
});

/** A screen with a square of each of these colours. */
function shows(...colours: string[]) {
	const png = new PNG({ width: 200, height: 120 });
	png.data.fill(255);
	colours.forEach((hex, i) => {
		const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
		for (let y = 20; y < 44; y++) for (let x = 20 + i * 50; x < 44 + i * 50; x++) png.data.set([r, g, b, 255], 4 * (y * 200 + x));
	});
	return png;
}

test('markers still on the screen after the press fail it: they were erased before, so what shows is not what was pressed', async () => {
	assert.equal(await make([click], { screen: shows('#336699') }).run(), 'ok');
	for (const left of MARKERS) assert.match(await make([click], { screen: shows(left) }).run(), /Marker pixels are still on the screen after pressing #pay/, left);
});
