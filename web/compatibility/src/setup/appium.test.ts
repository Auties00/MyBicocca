// Appium's project: the lockfile fits what is pinned, and has a hash for every package a machine fetches.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { APPIUM_HOME, DRIVERS, appiumPin, driverPin, type AppiumSystem } from './appium.ts';

interface Package {
	version?: string;
	resolved?: string;
	integrity?: string;
	link?: boolean;
	inBundle?: boolean;
	dependencies?: Record<string, string>;
}
const lockOf = (file: string | URL) => (JSON.parse(readFileSync(file, 'utf8')) as { packages: Record<string, Package> }).packages;
const appium = lockOf(join(APPIUM_HOME, 'package-lock.json'));

test('Appium and its drivers are pinned to one version each, and the lockfile has those', () => {
	const pins: [string, string, string][] = [['', 'appium', appiumPin()], ...(Object.keys(DRIVERS) as AppiumSystem[]).map((system): [string, string, string] => [system, DRIVERS[system].name, driverPin(system)])];
	for (const [where, name, version] of pins) {
		assert.match(version, /^\d+\.\d+\.\d+$/, name);
		assert.equal(appium[where]?.dependencies?.[name], version, `npm install --package-lock-only was not run in appium/ after ${name} changed`);
		// Beside each other, where Appium looks for them.
		assert.equal(appium[`node_modules/${name}`]?.version, version);
	}
});

test('every package of the lockfiles is npm’s, with its hash', () => {
	for (const packages of [appium, lockOf(new URL('../../../../.github/actions/pr-page/package-lock.json', import.meta.url))]) {
		const fetched = Object.entries(packages).filter(([path, p]) => path.includes('node_modules/') && !p.link && !p.inBundle);
		assert.ok(fetched.length > 10);
		for (const [path, p] of fetched) {
			assert.match(p.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//, path);
			assert.match(p.integrity ?? '', /^sha512-/, path);
		}
	}
});
