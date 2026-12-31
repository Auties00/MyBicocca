import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./matrix.ts', import.meta.url));

test('it writes the outputs, or fails clearly without GITHUB_OUTPUT', () => {
	const env = { ...process.env };
	for (const key of ['GITHUB_OUTPUT', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
	const failed = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
	assert.notEqual(failed.status, 0);
	assert.match(failed.stderr, /GITHUB_OUTPUT is not set/);

	const dir = mkdtempSync(join(tmpdir(), 'output-'));
	try {
		const file = join(dir, 'output');
		writeFileSync(file, '');
		const done = spawnSync(process.execPath, [script], {
			env: { ...env, GITHUB_OUTPUT: file },
			encoding: 'utf8'
		});
		assert.equal(done.status, 0, done.stderr);
		const written = readFileSync(file, 'utf8');
		for (const output of ['first', 'first-macos', 'groups', 'groups-macos'])
			assert.match(written, new RegExp(`^${output}=\\{"include":\\[`, 'm'));
		assert.match(written, /^earlier=$/m, 'nothing could be asked of GitHub: every target runs');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
