import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
		acted: [], info: { system: opts.system ?? 'iOS 26.0' }, through: false,
		core: { firstTap: { take: () => !!opts.firstTap }, lostClicks: opts.used ?? 0, lostFingers: 0, sim: { version: '26.0' } },
		guard: (_: string, w: any) => w(), snapshot: async () => {}, viewport: async () => ({ visual: { height: 700 } }),
		mark: async () => { marks++; opts.onMark?.(page, marks); return { at: { x: 1, y: 1 }, scale: 1 }; },
		script: async (source: string) => (source === MARKED_FOCUSED ? opts.focused === 'before' || (!!opts.focused && n > 0) : {}), keyboardShown: async () => false, frame: async () => { throw Error('pressed'); },
		driver: { execute: async () => taps[Math.min(n, taps.length - 1)]!(page, ++n) },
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
	assert.doesNotMatch(m.d.acted.join('\n'), /pressed once more \(/);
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
