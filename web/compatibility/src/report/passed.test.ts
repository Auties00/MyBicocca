import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { passed } from './passed.ts';

const dir = mkdtempSync(join(tmpdir(), 'passed-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('a configuration passed only when its report is there, finished, and names no failure', () => {
	const file = join(dir, 'ctrf.json');
	const left = (text: string) => (writeFileSync(file, text), passed(file));
	const report = (failed: number, extra: object) => JSON.stringify({ results: { summary: { failed }, environment: { extra } } });
	assert.equal(passed(file), false, 'none left');
	assert.equal(left(report(0, { ended: 5 })), true);
	assert.equal(left(report(1, { ended: 5 })), false);
	assert.equal(left(report(0, {})), false, 'stopped before its end');
	assert.equal(left(report(0, { ended: 5 }).slice(0, -3)), false, 'cut short');
});
