import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { targets } from './matrix.ts';
import { plan } from './plan.ts';
import { provider } from './runners.ts';

test('what a target needs gives the one label that has it, and needs none or several have are refused', () => {
	assert.equal(provider.runsOn({ system: 'macos', xcode: 27 }), 'xcode-27');
	assert.equal(provider.runsOn({ system: 'macos', version: '26', xcode: 26 }), 'macos-26');
	assert.equal(provider.runsOn({ system: 'linux', version: '24.04', kvm: true }), 'ubuntu-24.04');
	assert.equal(provider.runsOn({ system: 'windows', version: '11', arch: undefined }), 'windows-11-arm');
	assert.throws(() => provider.runsOn({ system: 'macos', version: '15', xcode: 27 }), /No image .* has what a target needs: .*"xcode":27/);
	assert.throws(() => provider.runsOn({ system: 'linux' }), /ubuntu-22\.04 and ubuntu-24\.04 and ubuntu-26\.04 have/);
	assert.throws(() => provider.system('ubuntu-latest'), /ubuntu-latest is no image/);
	assert.throws(() => provider.system('constructor'), /no image/);
	for (const label of provider.labels) assert.ok(targets.some((t) => t.runner === label), `${label} is used by no target`);
});

test('the provider’s labels stand in its own file alone: the target lists and the workflows of the matrix name needs', () => {
	const label = new RegExp(`['"](${provider.labels.map((l) => l.replace('.', '\\.')).join('|')})['"]`);
	const here = fileURLToPath(new URL('./', import.meta.url));
	for (const file of ['ios.ts', 'android.ts', 'groups.ts', 'plan.ts', 'camera.ts', 'runners.ts']) assert.doesNotMatch(readFileSync(join(here, file), 'utf8'), label, file);
	// The desktops' own names begin like the labels, and give no label themselves.
	assert.doesNotMatch(readFileSync(join(here, 'matrix.ts'), 'utf8'), /runner: '/);
	const workflows = fileURLToPath(new URL('../../../../.github/workflows/', import.meta.url));
	assert.match(readFileSync(join(workflows, 'web-compatibility-group.yml'), 'utf8'), /\n    runs-on: \$\{\{ matrix\.runner \}\}\r?\n/);
	for (const file of readdirSync(workflows).filter((f) => /^web-(app|compatibility-(group|full))\.yml$/.test(f))) {
		const text = readFileSync(join(workflows, file), 'utf8');
		assert.doesNotMatch(text, /matrix\.runner (==|!=)|\(matrix\.runner,/, file);
		assert.doesNotMatch(text, /runs-on: (macos|windows|xcode|ubuntu-2)/, file);
	}
});

test('Windows on ARM is given the x64 packages, before anything is installed', () => {
	const text = readFileSync(fileURLToPath(new URL('../../../../.github/workflows/web-compatibility-group.yml', import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
	const first = text.split('\n    steps:\n')[1].split(/\n(?=      - )/)[0];
	// GitHub's words for a system and a processor (runner.os, runner.arch): X86, X64, ARM (32 bit) or ARM64.
	assert.match(first, /^      - name: .*\n(?:        #.*\n)*        if: runner\.os == 'Windows' && runner\.arch == 'ARM64'\n/);
	assert.match(first, /\n        run: echo npm_config_arch=x64 >> "\$GITHUB_ENV"$/);
	assert.ok(targets.some((t) => t.runner === provider.runsOn({ system: 'windows', arch: 'arm64' })), 'no target needs it any more');
});

test('another plan is one value: with its slots every job may start at once, and none of the machines kept free is taken', () => {
	const slots = { total: 500, macos: 50, reserved: 2 };
	const plans = plan(targets, undefined, slots);
	const of = (mac: boolean) => plans.filter((p) => p.targets.some((t) => provider.system(t.runner) === 'macos') === mac);
	const sum = (own: typeof plans) => own.reduce((n, p) => n + p.maxParallel, 0);
	assert.equal(sum(of(true)), 50);
	assert.ok(sum(of(false)) <= 448);
	for (const p of of(false)) assert.equal(p.maxParallel, p.targets.length, p.group);
	assert.deepEqual(plans.map((p) => p.targets.map((t) => t.id)), plan(targets, undefined).map((p) => p.targets.map((t) => t.id)), 'the same jobs in the same order');
});
