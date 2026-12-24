// The simulator's time zone is the host Mac's: changed on CI only, where the Mac is the job's own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Unsupported } from '../device.ts';
import { hostZone } from './settings.ts';

test("the Mac's time zone is left alone off CI", async () => {
	const ci = process.env.CI;
	delete process.env.CI;
	try {
		const d = { core: {}, token: { check: () => {} } } as unknown as Parameters<typeof hostZone>[0];
		await assert.rejects(hostZone(d, 'Asia/Tokyo'), Unsupported);
		await assert.rejects(hostZone(d, undefined), Unsupported);
	} finally {
		if (ci !== undefined) process.env.CI = ci;
	}
});
