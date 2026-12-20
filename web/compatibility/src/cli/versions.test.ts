import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { versionLines } from './versions.ts';

test('it loads before `npm ci`: nothing it runs imports a package', () => {
	// The change check runs it on a bare checkout; a package import there fails every pull request.
	const seen = new Set<string>();
	const visit = (file: string) => {
		if (seen.has(file)) return;
		seen.add(file);
		const source = readFileSync(file, 'utf8');
		for (const [, specifier] of source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'"]*?from\s+)?['"]([^'"]+)['"]/gm)) {
			if (specifier.startsWith('.')) visit(fileURLToPath(new URL(specifier, pathToFileURL(file))));
			else assert.ok(specifier.startsWith('node:'), `${file} imports ${specifier}`);
		}
	};
	visit(fileURLToPath(new URL('./versions.ts', import.meta.url)));
	assert.ok(seen.size > 1);
});

test('run directly, it appends the lines to $GITHUB_OUTPUT and prints them', () => {
	const dir = mkdtempSync(join(tmpdir(), 'versions-'));
	try {
		const output = join(dir, 'output');
		const script = fileURLToPath(new URL('./versions.ts', import.meta.url));
		const run = spawnSync(process.execPath, [script], {
			env: { ...process.env, GITHUB_OUTPUT: output },
			encoding: 'utf8'
		});
		assert.equal(run.status, 0, run.stderr);
		assert.equal(run.stdout, versionLines());
		assert.equal(readFileSync(output, 'utf8'), versionLines());
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
