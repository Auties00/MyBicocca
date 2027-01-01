import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	FIREFOX_POLICY_FILES,
	MAC_POLICY_FOLDER,
	policySteps,
	type Step
} from './policies.ts';
import { parse } from 'plist';
import { CHROMIUM_POLICIES, chromiumPrefs, firefoxPrefs, firefoxSettingPrefs } from './prefs.ts';

const writes = (steps: Step[]) =>
	steps.filter((s): s is Extract<Step, { write: string }> => 'write' in s);
const runs = (steps: Step[]) =>
	steps.filter((s): s is Extract<Step, { run: string }> => 'run' in s);

describe('policies', () => {
	it('writes Chromium’s policies into every Linux build’s folder, and Firefox’s', () => {
		const steps = policySteps('linux', ['/cache/firefox/linux-115/firefox/firefox']);
		const files = writes(steps).map((s) => s.write);
		// By name: each build reads its own folder alone, and one left out is a browser with its offers on.
		assert.deepEqual(
			files.filter((file) => file.endsWith('/policies/managed/ci.json')),
			['/etc/opt/chrome', '/etc/opt/chrome_for_testing', '/etc/chromium', '/etc/opt/edge', '/etc/brave', '/etc/opera', '/etc/vivaldi'].map((folder) => `${folder}/policies/managed/ci.json`)
		);
		assert.ok(files.includes(FIREFOX_POLICY_FILES.linux));
		assert.ok(files.includes('/cache/firefox/linux-115/firefox/distribution/policies.json'));
		const chromium = writes(steps).find((s) => s.write.startsWith('/etc/opt/chrome/'))!;
		assert.deepEqual(JSON.parse(chromium.content), CHROMIUM_POLICIES);
		assert.equal(chromium.root, true);
		assert.equal(runs(steps).length, 0);
	});

	it('writes each Chromium domain on macOS as one whole property list, then restarts the preference daemon', () => {
		const steps = policySteps('darwin');
		const files = writes(steps).filter((s) => s.write.startsWith(`${MAC_POLICY_FOLDER}/`));
		assert.deepEqual(
			files.map((s) => s.write),
			[
				'/Library/Managed Preferences/com.google.Chrome.plist',
				'/Library/Managed Preferences/com.google.chrome.for.testing.plist',
				'/Library/Managed Preferences/com.microsoft.Edge.plist'
			]
		);
		for (const file of files) {
			assert.equal(file.root, true);
			// Each value of its own type: a flag written as a number or a text is no policy.
			const written = parse(file.content);
			assert.deepEqual(written, CHROMIUM_POLICIES);
			assert.partialDeepStrictEqual(written, { TranslateEnabled: false, DefaultNotificationsSetting: 2, SyncDisabled: true });
		}
		assert.deepEqual(
			runs(steps).map((s) => s.run),
			['killall'],
			'no `defaults write`: its values went through the daemon and never reached the browsers'
		);
		assert.equal(runs(steps)[0]!.optional, true);
		const order = steps.map((s) => ('run' in s ? s.run : s.write));
		assert.ok(
			order.indexOf('killall') >
				order.indexOf('/Library/Managed Preferences/com.microsoft.Edge.plist')
		);
		const firefox = writes(steps).find((s) => s.write === FIREFOX_POLICY_FILES.darwin)!;
		assert.equal(
			firefox.when,
			'/Applications/Firefox.app/Contents/Resources',
			'only where Firefox is installed'
		);
	});

	it('writes the registry on Windows as DWORDs', () => {
		const steps = policySteps('win32');
		const signin = runs(steps).find(
			(s) => s.args.includes('BrowserSignin') && s.args[1]!.includes('Edge')
		)!;
		assert.deepEqual(signin.args, [
			'add',
			'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge',
			'/v',
			'BrowserSignin',
			'/t',
			'REG_DWORD',
			'/d',
			'0',
			'/f'
		]);
		const sync = runs(steps).find((s) => s.args.includes('SyncDisabled'))!;
		assert.equal(sync.args[7], '1');
		assert.equal(writes(steps)[0]!.write, FIREFOX_POLICY_FILES.win32);
		assert.equal(writes(steps)[0]!.root, false);
	});

	it('turns the offers off in prefs as well, and sets text sizes', () => {
		const chromium = chromiumPrefs({
			language: 'en',
			fontSize: 16,
			textScale: 2,
			minimumFontSize: 14
		});
		assert.deepEqual(chromium.translate_blocked_languages, ['en', 'it']);
		assert.equal(chromium['intl.accept_languages'], 'en');
		assert.equal((chromium as Record<string, unknown>)['webkit.webprefs.default_font_size'], 32);
		assert.equal((chromium as Record<string, unknown>)['webkit.webprefs.minimum_font_size'], 14);
		const firefox = firefoxPrefs({
			language: 'it',
			fontSize: 20,
			textScale: 1,
			minimumFontSize: 0
		});
		assert.equal(firefox['font.size.variable.x-western'], 20);
		assert.equal(firefox['font.size.monospace.x-western'], 16);
		assert.equal(firefox['font.minimum-size.x-western'], 0);
		assert.equal(firefox['browser.translations.enable'], false);
		for (const off of ['browser.preonboarding.enabled', 'nimbus.rollouts.enabled', 'app.shield.optoutstudies.enabled']) assert.equal(firefox[off], false, off);
		assert.equal(firefox['termsofuse.bypassNotification'], true);
		assert.deepEqual(
			firefoxSettingPrefs({
				colorScheme: 'light',
				reducedMotion: false,
				forcedColors: true,
				pointer: 'fine'
			}),
			{
				'layout.css.prefers-color-scheme.content-override': 1,
				'ui.prefersReducedMotion': 0,
				'browser.display.document_color_use': 2,
				'ui.primaryPointerCapabilities': 6,
				'ui.allPointerCapabilities': 6
			}
		);
	});
});
