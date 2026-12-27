import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { DESKTOP, PHONE } from './boxes.ts';
import { leftOut } from './layers.ts';

/** A device whose page is laid out `width` CSS px wide, with or without a camera. */
const device = (width: number, camera = false) =>
	({
		info: { browser: 'chrome', platform: 'android' },
		call: async (name: string) => {
			if (name === 'inspect') return { layoutWidth: width };
			if (name === 'hasCamera') return camera;
			throw Error(`not faked: ${name}`);
		}
	}) as unknown as Device;
const phone = { kind: 'android', family: 'phone', browser: 'chrome' } as unknown as Target;
const tablet = { kind: 'android', family: 'tablet', browser: 'chrome' } as unknown as Target;
const desktop = { kind: 'desktop', browser: 'chrome', runner: 'ubuntu-24.04' } as unknown as Target;
const windows = { kind: 'desktop', browser: 'chrome', runner: 'windows-2025' } as unknown as Target;
const safari = { kind: 'desktop', browser: 'safari', runner: 'macos-26' } as unknown as Target;
const iphone = { kind: 'ios', family: 'phone', browser: 'safari' } as unknown as Target;
// library-phone-list, a flow of the phone layout.
const phoneFlow = { phone: true };

test('a phone-layout flow is left out where the screen shows the wide layout, as on a turned phone', async () => {
	// The turned iPhone 15.5 (667 px), the case "reduced motion: flows" ran and failed: left out, said.
	assert.equal(await leftOut(device(667), phone, phoneFlow, undefined, true), 'This screen is too wide for the phone layout');
	// Upright, or at a desktop's phone size, it applies.
	assert.equal(await leftOut(device(390), phone, phoneFlow, undefined, true), undefined);
	assert.equal(await leftOut(device(390), desktop, phoneFlow, PHONE, true), undefined);
	// A phone layer keeps its own limit (the canteen's dish: a dialog up to about 867 px): not left out
	// by the flows' 600 on turned phones of 667, 851 or 948 px.
	for (const width of [667, 851, 948]) assert.equal(await leftOut(device(width), phone, phoneFlow, undefined), undefined);
});

test('the other layout, and what the browser cannot open, are left out with the reason', async () => {
	assert.match((await leftOut(device(390), tablet, phoneFlow, undefined)) ?? '', /phone layout/);
	assert.match((await leftOut(device(1280), desktop, phoneFlow, DESKTOP)) ?? '', /phone layout/);
	assert.match((await leftOut(device(390), phone, { wide: true }, undefined)) ?? '', /wide layout/);
	assert.match((await leftOut(device(390), iphone, { needs: 'camera' as const }, undefined)) ?? '', /no camera/);
	assert.equal(await leftOut(device(390, true), phone, { needs: 'camera' as const }, undefined), undefined);
	assert.match((await leftOut(device(390), tablet, { needs: 'camera' as const }, undefined)) ?? '', /no camera/);
	assert.match((await leftOut(device(390, true), phone, { needs: 'no-camera' as const }, undefined)) ?? '', /There is a camera/);
	// A flow for any layout applies at any width.
	assert.equal(await leftOut(device(667), phone, {}, undefined), undefined);
});

test('a camera other than config/camera.ts gives fails the twins, whichever runs', async () => {
	const camera = { needs: 'camera' as const };
	const none = { needs: 'no-camera' as const };
	// Made up where it is given, and not there: the scanner's flow would be left out with a green run.
	for (const item of [camera, none]) {
		await assert.rejects(leftOut(device(390), phone, item, undefined), /made-up camera is not there/);
		await assert.rejects(leftOut(device(1280), windows, item, DESKTOP), /made-up camera is not there/);
	}
	// A camera where none is given: a real one.
	for (const item of [camera, none]) {
		await assert.rejects(leftOut(device(390, true), tablet, item, undefined), /it would be a real one/);
		await assert.rejects(leftOut(device(1280, true), desktop, item, DESKTOP), /it would be a real one/);
	}
	// A layer that opens either way, on the scanner where there is a camera, is asked too.
	const either = { scans: true };
	await assert.rejects(leftOut(device(1280), windows, either, DESKTOP), /made-up camera is not there/);
	await assert.rejects(leftOut(device(1280, true), desktop, either, DESKTOP), /it would be a real one/);
	assert.equal(await leftOut(device(1280, true), windows, either, DESKTOP), undefined);
	assert.equal(await leftOut(device(1280), desktop, either, DESKTOP), undefined);
	// Safari on a Mac brings its own made-up camera: without it, red.
	await assert.rejects(leftOut(device(1280), safari, camera, DESKTOP), /made-up camera is not there/);
	assert.equal(await leftOut(device(1280, true), safari, camera, DESKTOP), undefined);
	assert.match((await leftOut(device(1280, true), safari, none, DESKTOP)) ?? '', /There is a camera/);
	// iOS decides for itself: either is fine.
	assert.equal(await leftOut(device(390, true), iphone, camera, undefined), undefined);
	assert.match((await leftOut(device(390), iphone, camera, undefined)) ?? '', /no camera/);
	// Nothing asked of a layer that needs no camera.
	assert.equal(await leftOut(device(390), phone, {}, undefined), undefined);
	assert.equal(await leftOut(device(667), phone, {}, undefined), undefined);
});
