import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { spawnSync } from 'node:child_process';
import { targetIdOf } from './cdp.ts';
import { executableOf, inactivePolicies, missingPolicies } from './device.ts';
import {
	CONTAINER_PROFILES,
	driversIn,
	FIRST_DISPLAY,
	profilesCleanup,
	seleniumArgs
} from './processes.ts';
import { displayScript, parseDisplay } from './provision.ts';

describe('the Selenium image', () => {
	const image = 'selenium/standalone-edge@sha256:' + 'a'.repeat(64);

	it('shares the host’s network, profiles and policies, headless without a screen', () => {
		const args = seleniumArgs(image, 4455, { profiles: '/tmp/profiles-x' });
		assert.deepEqual(args.slice(0, 6), ['run', '-d', '--rm', '--network', 'host', '--shm-size']);
		assert.ok(args.includes('SE_OPTS=--port 4455'));
		assert.ok(args.includes(`/tmp/profiles-x:${CONTAINER_PROFILES}`));
		assert.ok(args.includes('/etc/opt/edge/policies:/etc/opt/edge/policies:ro'));
		assert.ok(args.includes('START_VNC=false') && args.includes('SE_START_VNC=false'));
		assert.ok(!args.some((a) => a.startsWith('DISPLAY=')));
		assert.equal(args.at(-1), image);
	});

	it('draws on the host’s screen, its own Xvfb off in both spellings the pinned images read', () => {
		const args = seleniumArgs(image, 4455, { profiles: '/p', display: `:${FIRST_DISPLAY}` });
		assert.ok(args.includes(`DISPLAY=:${FIRST_DISPLAY}`));
		assert.ok(args.includes('START_XVFB=false') && args.includes('SE_START_XVFB=false'));
		assert.ok(args.includes(`/tmp/.X11-unix/X${FIRST_DISPLAY}:/tmp/.X11-unix/X${FIRST_DISPLAY}`));
		assert.notEqual(FIRST_DISPLAY, 99, 'not the display the images give their own Xvfb');
	});
});

describe('desktop helpers', () => {
	it('finds the executable in a browser’s command line', () => {
		assert.equal(
			executableOf('"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --type=x'),
			'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
		);
		assert.equal(
			executableOf('/opt/google/chrome/chrome --user-data-dir=/tmp/p'),
			'/opt/google/chrome/chrome'
		);
	});

	it('names the policies a policy page does not show', () => {
		const page = 'Criteri\nTranslateEnabled\nfalse\nOK\nPasswordManagerEnabledX\n';
		assert.deepEqual(missingPolicies(page, ['TranslateEnabled', 'PasswordManagerEnabled']), [
			'PasswordManagerEnabled'
		]);
	});
});

describe('the fixes of the verification review', () => {
	it('connects to a tab whichever form chromedriver gives its handle in', () => {
		assert.equal(
			targetIdOf('CDwindow-4A23FF6E427C0ACABBC87B68FCEA623C'),
			'4A23FF6E427C0ACABBC87B68FCEA623C'
		);
		assert.equal(
			targetIdOf('4A23FF6E427C0ACABBC87B68FCEA623C'),
			'4A23FF6E427C0ACABBC87B68FCEA623C'
		);
	});

	it('takes a policy as active only with an OK status', () => {
		const page = [
			'Criteri di Chrome',
			'TranslateEnabled',
			'false',
			'Macchina',
			'Obbligatoria',
			'OK',
			'PasswordManagerEnabled',
			'false',
			'Macchina',
			'Obbligatoria',
			'Errore, Ignorato',
			'BrowserSignin',
			'0'
		].join('\n');
		assert.deepEqual(
			inactivePolicies(page, [
				'TranslateEnabled',
				'PasswordManagerEnabled',
				'BrowserSignin',
				'SyncDisabled'
			]),
			['PasswordManagerEnabled', 'BrowserSignin', 'SyncDisabled']
		);
	});

	it('finds this process’s drivers among its children', () => {
		const names = /^(chrome|msedge|gecko|safari)driver\b/i;
		assert.deepEqual(
			driversIn(
				'12 msedgedriver.exe\n13 node.exe\n14 geckodriver\n15 geckodriver-0.37.1.exe\n',
				names
			),
			[12, 14, 15]
		);
	});

	it('leaves the image’s profiles deletable by the runner', () => {
		assert.deepEqual(profilesCleanup(), ['chmod', '-R', 'a+rwX', CONTAINER_PROFILES]);
	});

	it('writes and reads back a Windows display resolution with user32, not a Server-only cmdlet', () => {
		const set = displayScript({ width: 2560, height: 1440 });
		assert.match(set, /ChangeDisplaySettingsEx/);
		assert.match(set, /dmPelsWidth = 2560/);
		assert.doesNotMatch(set, /Set-DisplayResolution/);
		assert.doesNotMatch(
			displayScript(),
			/ChangeDisplaySettingsEx\(\[NullString\]/,
			'reading changes nothing'
		);
		assert.deepEqual(parseDisplay('2560x1440\r\n'), { width: 2560, height: 1440 });
		assert.equal(parseDisplay('nothing'), undefined);
	});

	it(
		'reads the display back on this machine (reading only)',
		{ skip: process.platform !== 'win32' },
		() => {
			const out = spawnSync(
				'powershell',
				['-NoProfile', '-NonInteractive', '-Command', displayScript()],
				{
					encoding: 'utf8'
				}
			);
			const now = parseDisplay(out.stdout);
			assert.ok(now && now.width > 0 && now.height > 0, out.stderr);
		}
	);
});
