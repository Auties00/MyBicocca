import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { linkAppium } from './appiumLink.ts';

/** A package at `dir` with these peer dependencies. */
const pkg = (dir: string, peers?: Record<string, string>) => {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: dir, ...(peers ? { peerDependencies: peers } : {}) }));
};

test("a driver's broken link to Appium, as a cache restored elsewhere leaves it, is made anew to this machine's Appium", () => {
	const at = mkdtempSync(join(tmpdir(), 'appium-link-'));
	try {
		const home = join(at, 'home');
		const appium = join(at, 'global', 'appium');
		pkg(appium);
		const driver = join(home, 'node_modules', 'appium-uiautomator2-driver');
		pkg(driver, { appium: '^4.0.0' });
		// As restored: its link leads to a Node that is not there.
		mkdirSync(join(driver, 'node_modules'), { recursive: true });
		symlinkSync(join(at, 'gone', 'appium'), join(driver, 'node_modules', 'appium'), process.platform === 'win32' ? 'junction' : 'dir');
		// A scoped plugin, with no link yet; and a package that is no extension.
		const plugin = join(home, 'node_modules', '@scope', 'appium-plugin');
		pkg(plugin, { appium: '^4.0.0' });
		pkg(join(home, 'node_modules', 'lodash'));
		const made = linkAppium(home, appium);
		assert.deepEqual(made.sort(), [join(driver, 'node_modules', 'appium'), join(plugin, 'node_modules', 'appium')].sort());
		for (const link of made) assert.equal(realpathSync(link), realpathSync(appium));
		assert.equal(existsSync(join(home, 'node_modules', 'lodash', 'node_modules')), false);
		// Made again: a link that already leads there is left alone.
		assert.deepEqual(linkAppium(home, appium), []);
		assert.equal(realpathSync(readlinkSync(join(driver, 'node_modules', 'appium'))), realpathSync(appium));
		// No Appium where it is told to link: it throws, and the working links stay as they were.
		assert.throws(() => linkAppium(home, join(at, 'nowhere', 'appium')), /No Appium at/);
		for (const link of made) assert.equal(realpathSync(link), realpathSync(appium));
	} finally {
		rmSync(at, { recursive: true, force: true });
	}
});

test('an empty or missing home links nothing', () => {
	const at = mkdtempSync(join(tmpdir(), 'appium-link-'));
	try {
		assert.deepEqual(linkAppium(join(at, 'none'), join(at, 'appium')), []);
	} finally {
		rmSync(at, { recursive: true, force: true });
	}
});
