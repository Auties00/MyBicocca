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
	delete env.GITHUB_OUTPUT;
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
		for (const output of ['groups', 'groups-macos'])
			assert.match(written, new RegExp(`^${output}=\\{"include":\\[`, 'm'));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
