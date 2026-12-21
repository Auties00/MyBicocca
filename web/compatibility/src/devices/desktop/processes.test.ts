import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { targetIdOf } from './cdp.ts';
import { inactivePolicies, missingPolicies } from './browserPages.ts';
import {
	CONTAINER_PROFILES,
	driversIn,
	executableOf,
	FIRST_DISPLAY,
	seleniumArgs
} from './processes.ts';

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
			executableOf('/opt/google/chrome/chrome --user-data-dir=/tmp/p', (path) => path === '/opt/google/chrome/chrome'),
			'/opt/google/chrome/chrome'
		);
		// macOS's `ps` leaves the spaces of /Applications unquoted.
		const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
		assert.equal(executableOf(`${chrome} --user-data-dir=/tmp/my p --app=x`, (path) => path === chrome), chrome);
		assert.equal(executableOf(chrome, (path) => path === chrome), chrome);
	});

	it('names the policies a policy page does not show', () => {
		const page = 'Criteri\nTranslateEnabled\nfalse\nOK\nPasswordManagerEnabledX\n';
		assert.deepEqual(missingPolicies(page, ['TranslateEnabled', 'PasswordManagerEnabled']), [
			'PasswordManagerEnabled'
		]);
	});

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
});
