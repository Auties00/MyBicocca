import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { tempFolder } from './temp.ts';

test('a temporary folder goes with what is in it, also after a failure', async () => {
	let path = '';
	await assert.rejects(async () => {
		await using folder = await tempFolder('test');
		path = folder.path;
		await writeFile(join(path, 'file'), 'x');
		throw RangeError('no');
	}, RangeError);
	assert.match(basename(path), /^mybicocca-test-/);
	assert.equal(existsSync(path), false);
});
