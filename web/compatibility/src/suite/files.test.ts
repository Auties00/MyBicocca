import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { test } from 'node:test';
import type { Target } from '../config/schema.ts';
import { AREAS, suiteFiles } from './files.ts';

test("the API 28 image's Chrome 69 runs only the notice's areas", () => {
	const on28 = (chrome: string) => ({ kind: 'android', family: 'phone', browser: 'chrome', chrome, image: 'playstore', api: '28' }) as unknown as Target;
	assert.deepEqual(
		suiteFiles(on28('image')).map((f) => basename(f, '.ts')),
		['start', 'unsupported', 'popups']
	);
	// A Chrome at or above the app's oldest runs everything, however it came on the phone.
	assert.equal(suiteFiles(on28('pinned')).length, AREAS.length);
});
