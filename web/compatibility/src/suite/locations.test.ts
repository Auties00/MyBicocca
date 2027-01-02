import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getCallSites } from 'node:util';
import { callerLocation } from './locations.ts';

test("a scenario's place is the first caller outside the suite's own files", () => {
	const at = (scriptName: string, lineNumber: number) => ({ functionName: '', scriptId: '1', scriptName, lineNumber, columnNumber: 3, column: 3 });
	const own = [at(new URL('./locations.ts', import.meta.url).href, 20), at(new URL('./context.ts', import.meta.url).href, 90)];
	assert.deepEqual(callerLocation([...own, at(new URL('./areas/pages.ts', import.meta.url).href, 12), at('node:internal/modules/esm/module_job', 271)]), {
		file: fileURLToPath(new URL('./areas/pages.ts', import.meta.url)),
		line: 12,
		column: 3
	});
	assert.equal(callerLocation(own), undefined);
	// As `scenario()` asks: the file and the line as they are written, TypeScript and all.
	const [here] = getCallSites();
	assert.deepEqual(callerLocation(), { file: fileURLToPath(import.meta.url), line: here.lineNumber + 1, column: 19 });
});
