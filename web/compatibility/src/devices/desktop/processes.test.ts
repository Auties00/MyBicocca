import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { targetIdOf } from './cdp.ts';
import { inactivePolicies, missingPolicies } from './browserPages.ts';
import {
	CONTAINER_PROFILES,
	childDrivers,
	executableOf,
	FIRST_DISPLAY,
	holding,
	killTree,
	listProcesses,
	ownChild,
	psProcesses,
	seleniumArgs,
	startSafaridriver,
	treeOf,
	windowsProcesses,
	type ProcessEntry
} from './processes.ts';

describe('the Selenium image', () => {
	const image = 'selenium/standalone-edge@sha256:' + 'a'.repeat(64);

	it('shares the host’s network, profiles and policies, headless without a screen', () => {
		const args = seleniumArgs(image, 4455, { profiles: '/tmp/profiles-x' });
		assert.deepEqual(args.slice(0, 6), ['run', '-d', '--rm', '--network', 'host', '--shm-size']);
		assert.ok(args.includes('SE_OPTS=--port 4455'));
		// Two at once: the page, and an app window started beside it. The image holds itself to one.
		assert.ok(args.includes('SE_NODE_MAX_SESSIONS=2') && args.includes('SE_NODE_OVERRIDE_MAX_SESSIONS=true'));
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

describe('Safari’s driver', () => {
	it('is ended when it does not get ready', async () => {
		let driver: ChildProcess | undefined;
		const never = () => (driver = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }));
		try {
			await assert.rejects(startSafaridriver(never, 500), /was not ready in 500 ms/);
			assert.ok(driver!.exitCode !== null || driver!.signalCode !== null, 'the driver still runs');
		} finally {
			driver?.kill('SIGKILL');
		}
	});

	it('fails at once, with the reason, where it cannot be started', async () => {
		const began = Date.now();
		await assert.rejects(startSafaridriver(() => spawn('no-such-driver'), 5000), /ENOENT/);
		assert.ok(Date.now() - began < 4000, 'nothing is waited for: no process was made');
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
		const commands = [
			String.raw`"C:\cache dir\msedgedriver.exe" --port=1`,
			'node.exe chromedriver',
			'/home/runner/cache/geckodriver --port 2',
			String.raw`C:\cache\geckodriver-0.37.1.exe --port 3`,
			'/opt/not-chromedriver',
			// Ended, and not reaped yet.
			'[chromedriver] <defunct>'
		];
		const list = [...commands.map((command, i) => ({ pid: 12 + i, ppid: 5, started: 0, command })), { pid: 20, ppid: 6, started: 0, command: '/opt/chromedriver' }];
		assert.deepEqual(childDrivers(list, 5).map((p) => p.pid), [12, 14, 15]);
	});
});

describe('ending a process the suite started', () => {
	const at = (seconds: number) => Date.UTC(2026, 11, 23, 4, 0, seconds);
	const ours = (pid: number, ppid: number, started: number, command = 'chromedriver'): ProcessEntry => ({
		pid,
		ppid,
		started: at(started),
		command
	});
	// The driver the suite started at 0 s, its browser and a renderer; a stranger's process whose
	// recorded parent is the driver's pid but which began before it (Windows keeps dead parents' pids).
	const driver = ours(100, 1, 0);
	const list = [
		driver,
		ours(200, 100, 2, 'chrome --user-data-dir=/p/x'),
		ours(300, 200, 3, 'chrome --type=renderer --user-data-dir=/p/x'),
		ours(400, 100, -50, 'stranger.exe'),
		ours(500, 1, 30, 'emulator.exe')
	];

	it('ends it and what it started, not a process older than its parent', () => {
		assert.deepEqual(treeOf(driver, () => true, list), [100, 200, 300]);
		const killed: number[] = [];
		killTree(driver, () => true, list, (pid) => killed.push(pid));
		assert.deepEqual(killed, [100, 200, 300]);
	});

	it('ends nothing once its pid belongs to another process, or to one that is not ours', () => {
		// The driver ended; the emulator, started later, got its pid.
		const reused = [{ ...list[4], pid: 100 }, ...list.slice(1)];
		const killed: number[] = [];
		killTree(driver, () => true, reused, (pid) => killed.push(pid));
		assert.deepEqual(killed, []);
		assert.deepEqual(treeOf(driver, (p) => p.ppid === 999, list), []);
		assert.deepEqual(treeOf(undefined, () => true, list), []);
		assert.deepEqual(treeOf(ours(600, 1, 0), () => true, list), []);
	});

	it('ends the processes left by a browser whose launcher ended, by its profile', () => {
		const left = list.filter(holding('/p/x'));
		assert.deepEqual(left.flatMap((p) => treeOf(p, holding('/p/x'), list)), [200, 300, 300]);
		assert.deepEqual(treeOf(list[4], holding('/p/x'), list), []);
	});

	it('reads when each process started, on Windows and from ps', () => {
		const list = [
			{ pid: 4, ppid: 0, started: 0, command: 'System' },
			{ pid: 812, ppid: 4, started: Date.UTC(2026, 11, 23, 3), command: '"C:\\x\\a.exe" --flag' }
		];
		assert.deepEqual(windowsProcesses(JSON.stringify(list)), list);
		assert.deepEqual(windowsProcesses(''), [], 'no answer');
		const [entry] = psProcesses('  812     1 Wed Dec 23 04:31:03 2026 /usr/bin/chrome --type=gpu\n');
		assert.equal(entry.pid, 812);
		assert.equal(entry.ppid, 1);
		assert.equal(entry.command, '/usr/bin/chrome --type=gpu');
		assert.equal(entry.started, new Date(2026, 11, 23, 4, 31, 3).getTime());
	});
});

describe('finding the suite\'s processes', () => {
	it('knows a profile folder by its whole name, its slashes either way, in any case on Windows', () => {
		const at = (command: string) => ({ pid: 1, ppid: 0, started: 0, command });
		const linux = holding('/tmp/profiles/opera-j', 'linux');
		assert.ok(linux(at('opera --user-data-dir=/tmp/profiles/opera-j --type=gpu')));
		assert.ok(linux(at('crashpad --database=/tmp/profiles/opera-j/Crash Reports')));
		assert.ok(!linux(at('opera --user-data-dir=/tmp/profiles/opera-j2')));
		assert.ok(!linux(at('opera --user-data-dir=/tmp/profiles/OPERA-J')));
		const windows = holding('C:\\Users\\Niccolò\\profiles\\edge-j', 'win32');
		assert.ok(windows(at('"msedge.exe" --user-data-dir="C:\\Users\\Niccolò\\profiles\\edge-j" --flag')));
		assert.ok(windows(at('msedge.exe --user-data-dir=c:/users/niccolò/profiles/EDGE-J')));
		assert.ok(!windows(at('msedge.exe --user-data-dir=C:\\Users\\Niccolò\\profiles\\edge-j2')));
	});

	it('reads a command line with letters past ASCII as it was given', async () => {
		const mark = `Niccolò-${process.pid}-${Date.now()}`;
		const began = Date.now();
		const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)', mark], { stdio: 'ignore' });
		try {
			// Listed once its program runs, which a busy machine lets wait.
			for (const end = Date.now() + 60_000; !(await listProcesses()).some((p) => p.command.includes(mark)) && Date.now() < end; ) await delay(250);
			const list = await listProcesses();
			const found = list.filter((p) => p.command.includes(mark));
			assert.deepEqual(found.map((p) => p.pid), [child.pid]);
			assert.equal(found[0].ppid, process.pid);
			// `ps` reckons from the boot, up to 2 s off; a busy machine starts it late.
			assert.ok(found[0].started > began - 3000 && found[0].started < Date.now(), `${found[0].started}, begun at ${began}`);
			assert.ok(holding(mark)(found[0]) || found[0].command.endsWith(mark));
			killTree(found[0], ownChild, list);
			await once(child, 'exit');
		} finally {
			child.kill();
		}
	});
});
