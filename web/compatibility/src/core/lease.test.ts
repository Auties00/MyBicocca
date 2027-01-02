import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { sideOf } from './errors.ts';
import { Abandoned as DevicesOwn } from '../devices/device.ts';
import { Abandoned, checkpoint, lease, leaseSignal } from './lease.ts';

class Phone {
	#sent: string[] = [];
	readonly info = { model: 'one' };
	get sent() {
		return this.#sent;
	}
	async press(what: string) {
		checkpoint();
		this.#sent.push(what);
		return what;
	}
	async type(keys: string) {
		for (const key of keys) {
			await delay(5);
			await this.press(key);
		}
	}
	pause = () => delay(10_000, undefined, { signal: leaseSignal() });
	bars = { measure: async () => this.press('bars') };
	opened = async () => this;
	notes = () => 'a note';
	film?: { start(): Promise<void> };
}
const options = { sync: ['notes'], gives: ['opened'] } as const;

describe('a view of a device', () => {
	test('does what the device does, and lacks what it lacks', async () => {
		const phone = new Phone();
		const { view } = lease(phone, options);
		assert.equal(await view.press('a'), 'a');
		await view.bars.measure();
		assert.deepEqual(view.sent, ['a', 'bars']);
		assert.equal(view.info, phone.info);
		assert.equal(view.notes(), 'a note');
		assert.equal(view.film, undefined);
	});
	test('given up, it rejects with why, in its capabilities and in the tabs it opened too', async () => {
		const phone = new Phone();
		const { view, abandon } = lease(phone, options);
		const tab = await view.opened();
		abandon('out of time');
		for (const call of [() => view.press('a'), () => view.bars.measure(), () => tab.press('a'), () => view.opened()])
			await assert.rejects(call(), (error) => error instanceof Abandoned && error.message === 'out of time');
		assert.equal(view.notes(), 'a note');
		assert.deepEqual(phone.sent, []);
	});
	test('work already going ends at its next step, a pause at once', async () => {
		const phone = new Phone();
		const { view, abandon } = lease(phone, options);
		const typing = view.type('a'.repeat(200));
		const pause = view.pause();
		await delay(40);
		const start = Date.now();
		abandon('out of time');
		await assert.rejects(pause);
		assert.ok(Date.now() - start < 1000);
		await assert.rejects(typing, Abandoned);
		const sent = phone.sent.length;
		await delay(40);
		assert.equal(phone.sent.length, sent);
		assert.ok(sent < 200);
	});
	test('another scenario on the same device goes on, one inside it does not', async () => {
		const phone = new Phone();
		const first = lease(phone, options);
		const outer = lease({ inner: async () => lease(phone, options).view.type('abcdefghij'.repeat(10)) });
		const inner = outer.view.inner();
		first.abandon('out of time');
		assert.equal(await lease(phone, options).view.press('b'), 'b');
		outer.abandon('over');
		await assert.rejects(inner, /over/);
	});
	test('a lease made within another at once ends with it, and none is made once it is over', async () => {
		const phone = new Phone();
		const outer = lease(phone, options);
		const inner = outer.within(() => lease(phone, options));
		assert.equal(await inner.view.press('a'), 'a');
		outer.abandon('over');
		await assert.rejects(inner.view.press('b'), /over/);
		assert.throws(() => outer.within(() => lease(phone, options)), Abandoned);
		assert.deepEqual(phone.sent, ['a']);
	});
	test("what a call throws is the machinery's, unchanged", async () => {
		const lost = Error('socket hang up');
		const { view } = lease({ press: () => Promise.reject(lost) });
		await assert.rejects(view.press(), lost);
		assert.equal(sideOf(lost), 'infrastructure');
	});
	test('is the abandoned device the suite and the platforms ask for', () => assert.equal(DevicesOwn, Abandoned));
	test('is given up once', () => {
		let times = 0;
		const { abandon } = lease(new Phone(), options);
		abandon('a', () => times++);
		abandon('b', () => times++);
		assert.equal(times, 1);
	});
});
