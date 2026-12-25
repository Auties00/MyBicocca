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
const phone = { kind: 'android', family: 'phone' } as unknown as Target;
const tablet = { kind: 'android', family: 'tablet' } as unknown as Target;
const desktop = { kind: 'desktop', browser: 'chrome' } as unknown as Target;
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
	assert.match((await leftOut(device(390), phone, { needs: 'camera' as const }, undefined)) ?? '', /no camera/);
	assert.equal(await leftOut(device(390, true), phone, { needs: 'camera' as const }, undefined), undefined);
	// A flow for any layout applies at any width.
	assert.equal(await leftOut(device(667), phone, {}, undefined), undefined);
});
