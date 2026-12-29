// When the audit's line about fixed parts is Safari 26.0's own fault and the scenario may end as skipped
// (src/suite/safariShift.ts): exactly 24 points short with no keyboard, and a plain page just as wrong in the
// same browser. Anything else stays a failure.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { targets } from '../config/matrix.ts';
import type { Device } from '../devices/device.ts';
import { ADRIFT, BARE_TOO } from '../page/options.ts';
import { begin, type Context } from './context.ts';
import { audit } from './steps.ts';
import { mayShift, plainToo, SafariShift, short, withoutShift, type Look } from './safariShift.ts';

/** The study plan and the plain page as the iPhone with 26.0 gave them (rented Mac, 27 Dec 2026). */
const app: Look = { width: 393, inner: 739, shown: 715, top: null, keyboard: false };
const plain: Look = { ...app, top: -24 };
const right: Look = { ...app, shown: 739, top: 0 };

const bar = `${ADRIFT}nav.tabbar "Navigazione principale"${BARE_TOO}`;
const under = 'The end of the page stays under the tab bar: dd.value "2024/25"';

beforeEach(() => begin({ unprevented: new Set() } as unknown as Context));

/** An iPhone whose app page has the problems, whose windows read as given, and what it was asked to do. */
function phone(problems: string[], at: Look, then: Look, broken = false) {
	const done: string[] = [];
	const calls: unknown[][] = [];
	let on = at;
	const device = {
		info: { platform: 'ios' },
		bars: { fold: async () => (done.push('fold'), true) },
		keyboard: { shown: async () => on.keyboard },
		open: async (url: string) => {
			if (broken) throw Error('the page did not load');
			done.push(url);
			on = then;
		},
		call: async (name: string, args: unknown[]) => {
			if (name === 'audit') return calls.push(args), problems;
			if (name === 'layer') return null;
			if (name === 'windowShown') return on;
			if (name === 'viewport')
				return { innerWidth: on.width, innerHeight: on.inner, visual: { offsetLeft: 0, offsetTop: 0, width: on.width, height: on.shown, scale: 1 } };
			throw Error(`no ${name}`);
		}
	} as unknown as Device;
	return { device, done, calls, shift: new SafariShift(device, { url: (_build, path) => `http://site/${path}` }) };
}

describe('the fault of Safari on iOS 26.0', () => {
	it('is looked for on an iPhone with 26.0 alone', () => {
		const ids = targets.filter(mayShift).map((target) => target.id);
		assert.ok(ids.length > 0);
		for (const id of ids) assert.match(id, /^ios-26\.0-phone-\d/);
	});

	it('is left behind by a fresh Safari on an iPhone with 26.0; no other browser is started again', async () => {
		const fresh: string[] = [];
		for (const target of targets) {
			const opened: string[] = [];
			await withoutShift(target, { reopen: async (url) => void opened.push(url) }, { url: (build, path) => `${build}/${path}` });
			if (opened.length) fresh.push(target.id);
			for (const url of opened) assert.equal(url, 'demo/__ci/blank');
		}
		assert.deepEqual(fresh, targets.filter(mayShift).map((target) => target.id));
	});

	it('is exactly 24 points, half a point either way, with no keyboard', () => {
		assert.equal(short(app, 100), true);
		assert.equal(short({ ...app, shown: 714.5 }, 100), true);
		for (const shown of [739, 716, 714, 507]) assert.equal(short({ ...app, shown }, 100), false, `${shown}`);
		for (const keyboard of [true, undefined]) assert.equal(short({ ...app, keyboard }, 100), false, `${keyboard}`);
	});

	it('is 24 points of the screen at a page zoom too', () => {
		assert.equal(short({ ...app, inner: 1478, shown: 1430 }, 50), true);
		assert.equal(short({ ...app, inner: 1478, shown: 1454 }, 50), false);
	});

	it('is there only if the plain page is as short, in as wide a window, wherever its bar was read', () => {
		assert.equal(plainToo(app, plain, 100), true);
		for (const top of [-23.7, -24.34375, -0.34375]) assert.equal(plainToo(app, { ...plain, top }, 100), true, `${top}`);
		assert.equal(plainToo(app, right, 100), false);
		assert.equal(plainToo(app, { ...right, top: -24 }, 100), false);
		assert.equal(plainToo(app, { ...plain, width: 786 }, 100), false);
		assert.equal(plainToo(app, { ...plain, keyboard: true }, 100), false);
	});
});

describe('the audit’s problems with the fault', () => {
	it('lose the lines about fixed parts, which the plain page, swiped first, takes', async () => {
		const { done, shift } = phone([], app, plain);
		assert.deepEqual(await shift.keep('the study plan', [bar]), []);
		assert.deepEqual(await shift.judge(), []);
		assert.deepEqual(done, ['http://site/__ci/plain', 'fold']);
	});

	it('keep a part of the app’s that hangs in the page while Safari is as wrong', async () => {
		const own = `${ADRIFT}a.fab "Modifica percorso"`;
		const { shift } = phone([], app, plain);
		assert.deepEqual(await shift.keep('the study plan', [bar, own]), [own]);
	});

	it('keep every other problem of the page', async () => {
		const { shift } = phone([], app, plain);
		assert.deepEqual(await shift.keep('the services', [bar, under]), [under]);
	});

	it('come back when the plain page is right: the shift is the app’s own', async () => {
		const { shift } = phone([], app, right);
		assert.deepEqual(await shift.keep('the study plan', [bar]), []);
		assert.deepEqual(await shift.judge(), [`the study plan: ${bar}`]);
	});

	it('come back, all of them, when the plain page explains only one', async () => {
		const { device, shift } = phone([], { ...app, width: 844 }, plain);
		await shift.keep('turned', [bar]);
		const read = device.call;
		device.call = (async (name: string, args: unknown[]) => (name === 'windowShown' ? app : read(name as 'windowShown', args as []))) as Device['call'];
		await shift.keep('upright', [bar]);
		device.call = read;
		assert.deepEqual(await shift.judge(), [`turned: ${bar}`, `upright: ${bar}`]);
	});

	it('come back when the plain page cannot be asked', async () => {
		const { shift } = phone([], app, plain, true);
		await shift.keep('the study plan', [bar]);
		assert.deepEqual(await shift.judge(), [`the study plan: ${bar}`, 'The plain page could not be asked: the page did not load']);
	});

	it('stay in a window that is not short, and no plain page is asked', async () => {
		const { done, shift } = phone([], right, plain);
		assert.deepEqual(await shift.keep('the study plan', [bar]), [bar]);
		assert.deepEqual(await shift.judge(), []);
		assert.deepEqual(done, []);
	});
});

describe('the audit', () => {
	/** What the page's audit was asked with. */
	async function asked(shifted: boolean, scope?: string) {
		const { device, calls, shift } = phone(shifted ? [bar] : [], app, plain);
		await audit(device, 'the page', scope, shifted ? shift : undefined);
		return calls;
	}

	it('asks for no bare box on every other target: it stays as it was', async () => {
		assert.deepEqual([await asked(false), await asked(false, '.sheet')], [[[]], [['.sheet']]]);
	});

	it('asks for it with the fault looked for, and lets its lines go to the plain page', async () => {
		const calls = await asked(true);
		assert.ok(calls.length > 0);
		for (const args of calls) assert.deepEqual(args, [null, true]);
	});
});
