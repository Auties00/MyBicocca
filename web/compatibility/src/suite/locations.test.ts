import assert from 'node:assert/strict';
import test from 'node:test';
import { callerLocation } from './locations.ts';

test("a scenario's place is the first frame outside the suite's own files", () => {
	const stack = [
		'Error',
		`    at scenario (${new URL('./context.ts', import.meta.url).href}:90:3)`,
		`    at remember (${new URL('./locations.ts', import.meta.url).href}:20:3)`,
		'    at file:///C:/repo/src/suite/areas/pages.ts:12:1',
		'    at ModuleJob.run (node:internal/modules/esm/module_job:271:25)'
	].join('\n');
	const found = callerLocation(stack)!;
	assert.match(found.file, /pages\.ts$/);
	assert.equal(found.line, 12);
});
