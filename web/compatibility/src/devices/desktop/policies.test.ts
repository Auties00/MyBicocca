import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	FIREFOX_POLICY_FILES,
	LINUX_CHROMIUM_FOLDERS,
	policySteps,
	type Step
} from './policies.ts';
import { CHROMIUM_POLICIES, chromiumPrefs, firefoxPrefs, firefoxSettingPrefs } from './prefs.ts';

const writes = (steps: Step[]) =>
	steps.filter((s): s is Extract<Step, { write: string }> => 'write' in s);
const runs = (steps: Step[]) =>
	steps.filter((s): s is Extract<Step, { run: string }> => 'run' in s);

describe('policies', () => {
	it('writes Chromium’s policies into every Linux build’s folder, and Firefox’s', () => {
		const steps = policySteps('linux', ['/cache/firefox/linux-115/firefox/firefox']);
		const files = writes(steps).map((s) => s.write);
		for (const folder of LINUX_CHROMIUM_FOLDERS)
			assert.ok(files.includes(`${folder}/policies/managed/ci.json`), folder);
		assert.ok(files.includes(FIREFOX_POLICY_FILES.linux));
		assert.ok(files.includes('/cache/firefox/linux-115/firefox/distribution/policies.json'));
		const chromium = writes(steps).find((s) => s.write.startsWith('/etc/opt/chrome/'))!;
		assert.deepEqual(JSON.parse(chromium.content), CHROMIUM_POLICIES);
		assert.equal(chromium.root, true);
		assert.equal(runs(steps).length, 0);
	});

	it('writes Managed Preferences on macOS with their types, then restarts the preference daemon', () => {
		const steps = policySteps('darwin');
		const translate = runs(steps).find(
			(s) => s.args.includes('TranslateEnabled') && s.args[1]!.endsWith('com.google.Chrome')
		)!;
		assert.deepEqual(translate.args, [
			'write',
			'/Library/Managed Preferences/com.google.Chrome',
			'TranslateEnabled',
			'-bool',
			'false'
		]);
		const notifications = runs(steps).find((s) => s.args.includes('DefaultNotificationsSetting'))!;
		assert.deepEqual(notifications.args.slice(-2), ['-int', '2']);
		assert.equal(runs(steps).at(-1)!.run, 'killall');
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
