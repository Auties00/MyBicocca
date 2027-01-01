import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Device } from '../device.ts';
import { checkpoint } from '../../core/lease.ts';
import { ABANDON, lease } from './lease.ts';

/** A device that only counts what reaches it. */
function fake() {
	const reached: string[] = [];
	const device = {
		info: {
			platform: 'desktop',
			browser: 'chrome',
			browserVersion: '1',
			system: 's',
			device: 'd',
			screen: 'x',
			touch: false
		},
		open: async (url: string) => void reached.push('open ' + url),
		call: async () => reached.push('call'),
		reset: async () => void reached.push('reset'),
		window: {
			resize: async () => void reached.push('resize'),
			min: { width: 1, height: 1 },
			emulated: true
		}
	} as unknown as Device;
	return { device, reached };
}

describe('lease', () => {
	it('passes calls through until abandoned, then throws without reaching the device', async () => {
		const { device, reached } = fake();
		const l = lease(device);
		await l.open('a');
		await l.window!.resize(1, 1);
		l.abandon();
		await assert.rejects(l.open('b'), /abandoned/);
		await assert.rejects(l.call('url', []), /abandoned/);
		await assert.rejects(l.window!.resize(2, 2), /abandoned/);
		assert.equal(l.window!.emulated, true);
		assert.deepEqual(reached, ['open a', 'resize']);
	});

	it('leaves out what the device cannot do, and abandons leases of a lease with it', async () => {
		const { device } = fake();
		const l = lease(device);
		assert.equal(l.cpu, undefined);
		assert.equal('orientation' in l, false);
		const inner = l.lease();
		l.abandon();
		await assert.rejects(inner.reset(), /abandoned/);
	});

	it('stops work already running at its next step once abandoned', async () => {
		const steps: string[] = [];
		let release!: () => void;
		const gate = new Promise<void>((done) => (release = done));
		const device = {
			info: {},
			reset: async () => {
				steps.push('first');
				await gate;
				checkpoint();
				steps.push('second');
			}
		} as unknown as Device;
		const l = lease(device);
		const running = l.reset();
		l.abandon();
		release();
		await assert.rejects(running, /abandoned/);
		assert.deepEqual(steps, ['first']);
	});

	it('leases an installed app with the lease that asked for it', async () => {
		const app = { info: {}, open: async () => {} } as unknown as Device;
		const device = { info: {}, install: async () => app } as unknown as Device;
		const l = lease(device);
		const installed = await l.install!('x');
		await installed.open('a');
		l.abandon();
		await assert.rejects(installed.open('b'), /abandoned/);
	});

	it('leases a tab the page opened too, and gives its own notes still once abandoned', async () => {
		const tab = { info: {}, open: async () => {} } as unknown as Device;
		const device = { info: {}, opened: async () => tab, actionNotes: () => ['a note'] } as unknown as Device;
		const l = lease(device);
		const opened = await l.opened!();
		const again = opened.lease();
		await again.open('a');
		l.abandon();
		await assert.rejects(opened.open('b'), /This scenario timed out: its device was abandoned/);
		await assert.rejects(again.open('b'), /abandoned/);
		assert.throws(() => l.lease(), /abandoned/, 'at once, as it answers');
		assert.deepEqual(l.actionNotes!(), ['a note']);
	});

	it('tells the device when a lease is abandoned', () => {
		let told = 0;
		const device = { info: {}, [ABANDON]: () => told++ } as unknown as Device;
		const l = lease(device);
		l.abandon();
		l.abandon();
		assert.equal(told, 1);
	});
});
