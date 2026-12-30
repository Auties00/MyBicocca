// Whatever comes out of a device, on each platform, is known for the machine's: a library's own error thrown under it is
// no class of the suite's, and its words alone do not say whose failure it is (core/errors.ts `sideOf`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sideOf } from '../core/errors.ts';
import { lease as androidLease } from './android/lease.ts';
import { lease as desktopLease } from './desktop/lease.ts';
import type { Device } from './device.ts';
import { IosDevice } from './ios/device.ts';
import { Token } from './ios/lease.ts';

const lost = () => Error('The request was refused', { cause: Error('connect ECONNREFUSED 127.0.0.1:4723') });
const throwing = { open: () => Promise.reject(lost()), bars: { measure: () => Promise.reject(lost()) } } as unknown as Device;
const ios = Object.assign(Object.create(IosDevice.prototype) as object, { token: new Token() }) as unknown as { guard(what: string, work: () => Promise<never>): Promise<never>; gpuWatch: unknown };
ios.gpuWatch = () => undefined;

for (const [platform, call] of [
	['desktop', () => desktopLease(throwing).open('home')],
	['desktop, a member of a member', () => desktopLease(throwing).bars!.measure()],
	['android', () => androidLease(throwing).open('home')],
	['android, a member of a member', () => androidLease(throwing).bars!.measure()],
	['ios', () => ios.guard('open', () => Promise.reject(lost()))]
] as [string, () => Promise<unknown>][])
	test(`an error out of a device: ${platform}`, async () => {
		const error = await call().then(() => undefined, (e: unknown) => e);
		assert.ok(error instanceof Error);
		assert.equal(sideOf(error), 'infrastructure', error.message);
		assert.equal(sideOf(lost()), 'product', 'the same words of a check');
	});
