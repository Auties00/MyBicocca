// A setting the device did not touch is not recorded as set (settings.ts `untouched`): "page zoom
// 80%", which Safari has not, had left the zoom recorded at 80 % and ended 18.6 phone-1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceFault, Unsupported } from '../device.ts';
import { untouched } from './settings.ts';
import { Untouched } from './ui.ts';

test('a value the device cannot take, or a step that touched nothing, takes the record back; any other failure keeps it', () => {
	for (const [error, back] of [
		[new Unsupported('Safari has no Page Zoom of 80%'), true],
		[new Untouched("Safari's page menu did not open"), true],
		[new DeviceFault("Safari's Page Zoom did not reach 125%"), false]
	] as const) {
		let taken = false;
		assert.throws(() => untouched(error, () => (taken = true)), (e) => e === error);
		assert.equal(taken, back, error.message);
	}
});
