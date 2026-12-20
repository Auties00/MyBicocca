import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { UIAUTOMATOR2 } from '../config/pins.ts';
import { PINS } from '../devices/ios/versions.ts';
import { versionLines } from './versions.ts';

test('one line per pin, from the TypeScript pins', () => {
	assert.equal(
		versionLines(),
		`appium=${PINS.appium}\n` +
			`uiautomator2=${UIAUTOMATOR2}\n` +
			`xcuitest=${PINS.xcuitest}\n` +
			`firefox-tag=${PINS.firefox}\n` +
			`firefox-xcode=${PINS.firefoxXcode}\n`
	);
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
