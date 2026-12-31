import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { suiteEnded } from './running.ts';

/** A results folder in which the process `pid` says it writes (screen 1 of a target). */
function folder(pid?: number) {
	const root = mkdtempSync(join(tmpdir(), 'running-'));
	const file = join(root, 'a-target/screen-1/suite.pid');
	mkdirSync(join(root, 'a-target/screen-1'), { recursive: true });
	if (pid !== undefined) writeFileSync(file, String(pid));
	return { root, file, [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }) };
}

test('a suite that still writes is waited for until it has ended', async () => {
	using results = folder();
	const screen = join(results.root, 'a-target/screen-1');
	const film = join(screen, 'film.mp4');
	const script = `import { writeFileSync } from 'node:fs'; import { markRunning } from ${JSON.stringify(new URL('./running.ts', import.meta.url).href)};
		markRunning(${JSON.stringify(screen)}); setTimeout(() => writeFileSync(${JSON.stringify(film)}, 'whole'), 1500);`;
	spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'inherit' });
	for (let i = 0; !existsSync(results.file); i++) {
		if (i > 200) assert.fail('The process never said that it runs');
		await delay(50);
	}
	assert.ok(!existsSync(film));
	assert.equal(await suiteEnded(results.root), true);
	assert.ok(existsSync(film), 'what it wrote last is there');
	assert.ok(!existsSync(results.file), 'and it says no more that it runs');
});

test('two screens that end while the first is waited for are both over', async () => {
	using results = folder(process.pid);
	const second = join(results.root, 'a-target/screen-2');
	mkdirSync(second);
	writeFileSync(join(second, 'suite.pid'), String(process.pid));
	setTimeout(() => {
		rmSync(results.file);
		rmSync(join(second, 'suite.pid'));
	}, 300);
	assert.equal(await suiteEnded(results.root, 5000), true);
});

test('a suite that hangs is waited for until the limit, and no longer', async () => {
	const hung = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
	using results = folder(hung.pid);
	try {
		const began = Date.now();
		assert.equal(await suiteEnded(results.root, 1000), false);
		assert.ok(Date.now() - began >= 1000 && Date.now() - began < 5000, `${Date.now() - began} ms`);
	} finally {
		hung.kill('SIGKILL');
	}
});

test('nothing is waited for where no suite runs: none started, or one that was killed', async () => {
	using none = folder();
	using killed = folder(spawnSync(process.execPath, ['-e', '']).pid);
	const began = Date.now();
	assert.equal(await suiteEnded(none.root), true);
	assert.equal(await suiteEnded(killed.root), true);
	assert.equal(await suiteEnded(join(none.root, 'no-such-folder')), true);
	assert.ok(Date.now() - began < 5000);
	assert.ok(!existsSync(killed.file), 'what it left is no part of the results');
});
