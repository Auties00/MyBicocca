// The processes a desktop run owns besides the browser: the virtual screen on Linux, Safari's own
// driver per session, and Selenium's Edge image. Each is started and stopped here, and nothing else
// on the machine is touched. The browser's own processes are found here by the profile they use.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import { version as osVersion } from 'node:os';
import { win32 } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { run } from '../../core/process.ts';
import { messageOf } from '../../errors.ts';
import { freePort } from '../../net.ts';
import { exited } from '../../time.ts';
import { linuxScreen } from './display.ts';
import { scriptCommand } from './powershell.ts';

/** Waits for a WebDriver server's `/status` to say it is ready. */
async function waitReady(url: string, ms: number, process?: ChildProcess): Promise<void> {
	const end = Date.now() + ms;
	let last = '';
	while (Date.now() < end) {
		if (process && process.exitCode !== null)
			throw Error(`${url}: the driver exited (${process.exitCode})`);
		try {
			const response = await fetch(url + '/status');
			const body = (await response.json()) as { value?: { ready?: boolean; message?: string } };
			if (response.ok && body.value?.ready !== false) return;
			last = body.value?.message ?? String(response.status);
		} catch (error) {
			last = messageOf(error);
		}
		await delay(250);
	}
	throw Error(`${url} was not ready in ${ms} ms: ${last}`);
}

/** A process as the system lists it; `started`: when it began, in ms since 1970. */
export interface ProcessEntry {
	pid: number;
	ppid: number;
	started: number;
	command: string;
}

/**
 * How far apart two readings of one process's start may be: `ps` gives whole seconds, Windows
 * 100 ns. A process that took over a pid started later than that, or it would have had another.
 */
const SAME_START_MS = 1000;

/** PowerShell may take half a minute to start on a busy runner. */
const LIST_LIMIT = 120_000;

/** How the processes are listed: Windows through CIM, elsewhere through `ps`. */
function listing(): [string, string[], Record<string, string>?] {
	if (process.platform === 'win32') return scriptCommand('processes');
	// The start in English (LC_TIME=C), the command lines in UTF-8: the C locale writes `?` for
	// every byte past ASCII. An empty LC_ALL is none, which would rule over both.
	const env = { LC_ALL: '', LC_TIME: 'C', LC_CTYPE: process.platform === 'darwin' ? 'UTF-8' : 'C.UTF-8' };
	return ['ps', ['-A', '-o', 'pid=,ppid=,lstart=,args='], env];
}

function parsed(out: string): ProcessEntry[] {
	return process.platform === 'win32' ? windowsProcesses(out) : psProcesses(out);
}

/** Every process running; none where the system gives no list. */
export async function listProcesses(): Promise<ProcessEntry[]> {
	const [command, args, env] = listing();
	const said = await run(command, args, { limit: LIST_LIMIT, ...(env ? { env } : {}) }).catch(() => undefined);
	return parsed(said?.stdout ?? '');
}

/** The same while this process ends, when nothing can be waited for any more. */
function listProcessesNow(): ProcessEntry[] {
	const [command, args, env] = listing();
	return parsed(spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, ...env }, timeout: LIST_LIMIT }).stdout ?? '');
}

/** What scripts/processes.ps1 says. */
const WindowsProcesses = z.array(z.object({ pid: z.int(), ppid: z.int(), started: z.int(), command: z.string() }));

/** What the CIM listing says; nothing where it gave no answer. */
export const windowsProcesses = (said: string) => (said.trim() ? WindowsProcesses.parse(JSON.parse(said)) : []);

/** The lines of `ps -o pid=,ppid=,lstart=,args=` in the C locale (`Wed Dec 23 04:31:03 2026`). */
export function psProcesses(out: string): ProcessEntry[] {
	return out.split('\n').flatMap((line) => {
		const m = /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]{8}\s+\d{4})\s?(.*)$/.exec(line);
		if (!m) return [];
		const started = Date.parse(m[3].replace(/\s+/g, ' '));
		return [{ pid: Number(m[1]), ppid: Number(m[2]), started: Number.isNaN(started) ? 0 : started, command: m[4] }];
	});
}

/** The process `pid` as it is now, to know it again when it is to be ended (`killTree`). */
export const processAt = (pid: number | undefined, list: readonly ProcessEntry[]): ProcessEntry | undefined => (pid ? list.find((p) => p.pid === pid) : undefined);

/** Whether a process is a child of this one, as the drivers WebdriverIO starts are. */
export const ownChild = (p: ProcessEntry) => p.ppid === process.pid;

/**
 * The pids `killTree` ends: `target`, if the process with its pid is still the one it was (started
 * when it did) and `ours` says it is the suite's, then its descendants, each started after its
 * parent: a process whose recorded parent ended before it began is a stranger that took the pid
 * over (Windows keeps a dead parent's pid in its children, and reuses pids).
 */
export function treeOf(
	target: ProcessEntry | undefined,
	ours: (p: ProcessEntry) => boolean,
	list: readonly ProcessEntry[]
): number[] {
	if (!target) return [];
	const root = list.find((p) => p.pid === target.pid);
	if (!root || Math.abs(root.started - target.started) > SAME_START_MS || !ours(root)) return [];
	const found = [root];
	for (let i = 0; i < found.length; i++) {
		const parent = found[i];
		for (const child of list)
			if (
				child.ppid === parent.pid &&
				child.pid !== parent.pid &&
				child.started >= parent.started - SAME_START_MS &&
				!found.includes(child)
			)
				found.push(child);
	}
	return found.map((p) => p.pid);
}

/**
 * Ends a process the suite started and everything it started, only while it is still that process in
 * `list` (`treeOf`): a pid the suite read once may since belong to anyone. One already gone: nothing.
 */
export function killTree(
	target: ProcessEntry | undefined,
	ours: (p: ProcessEntry) => boolean,
	list: readonly ProcessEntry[],
	kill: (pid: number) => void = killPid
) {
	for (const pid of treeOf(target, ours, list)) kill(pid);
}

function killPid(pid: number) {
	try {
		// On Windows too: Node ends the process there as `taskkill /F` does.
		process.kill(pid, 'SIGKILL');
	} catch {
		// Gone already.
	}
}

/**
 * What is still running when the process ends, ended with it. A signal ends the process here only where
 * nobody else listens for it: a stopped job's command (cli/screen.ts) finishes its film and report first,
 * and cli/run.ts waits for that command; both then end by themselves, and this runs.
 */
const cleanups = new Set<() => void>();
let hooked = false;
export function onExit(cleanup: () => void): () => void {
	cleanups.add(cleanup);
	if (!hooked) {
		hooked = true;
		const run = () => {
			for (const f of cleanups) {
				try {
					f();
				} catch {
					// Each on its own: one failing leaves the others to run.
				}
			}
			cleanups.clear();
		};
		process.once('exit', run);
		for (const signal of ['SIGINT', 'SIGTERM'] as const)
			process.once(signal, () => {
				if (process.listenerCount(signal) > 0) return;
				run();
				process.exit(signal === 'SIGINT' ? 130 : 143);
			});
	}
	return () => cleanups.delete(cleanup);
}

/** The drivers this process started (chromedriver, msedgedriver, geckodriver, safaridriver), in a list of the processes. */
export function childDrivers(list: readonly ProcessEntry[], parent = process.pid): ProcessEntry[] {
	// WebdriverIO keeps versioned names (`geckodriver-0.37.1.exe`). A driver ended a moment ago stays listed elsewhere than
	// on Windows, as a zombie, until Node reaps it: it runs no more, and `ps` names it `[chromedriver] <defunct>`.
	return list.filter((p) => p.ppid === parent && /^(chrome|msedge|gecko|safari)driver\b/i.test(win32.basename(executableOf(p.command))));
}

/** Processes whose command line names a folder, with whether each is a browser's main process. */
export function processesWith(
	folder: string,
	list: readonly ProcessEntry[]
): (ProcessEntry & { main: boolean })[] {
	return list
		.filter(holding(folder))
		.map((p) => ({ ...p, main: !/--type=|-contentproc|chromedriver|msedgedriver|geckodriver/.test(p.command) }));
}

/**
 * Whether a process names a folder in its command line (a browser of the suite's own profile): the
 * folder itself, not one whose name only begins with it (`profile-j` is not `profile-j2`), its
 * slashes either way and, on Windows, in any case.
 */
export function holding(folder: string, platform: NodeJS.Platform = process.platform) {
	const windows = platform === 'win32';
	const plain = (text: string) => {
		const slashes = windows ? text.replaceAll('\\', '/') : text;
		return windows ? slashes.toLowerCase() : slashes;
	};
	const wanted = plain(folder).replace(/\/+$/, '');
	const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const named = new RegExp(`(?:^|[\\s"'=])${escaped}(?=$|[\\s"'/])`);
	return (p: ProcessEntry) => named.test(plain(p.command));
}

/**
 * The executable a command line starts: quoted on Windows when its path has spaces; unquoted from
 * `ps` (macOS's `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --flags`), the
 * shortest run of words up to a space that is a file.
 */
export function executableOf(command: string, isFile: (path: string) => boolean = fileAt): string {
	if (command.startsWith('"')) return command.slice(1, command.indexOf('"', 1));
	const words = command.split(' ');
	for (let n = 1; n <= words.length; n++) {
		const path = words.slice(0, n).join(' ');
		if (isFile(path)) return path;
	}
	return words[0];
}

function fileAt(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

/** The system in words: `Windows Server 2025 Datacenter`, `Ubuntu 24.04.1 LTS`, `macOS 15.5`. */
export function systemName(): string {
	if (process.platform === 'linux')
		try {
			return readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]+)/m)?.[1] ?? 'Linux';
		} catch {
			return 'Linux';
		}
	if (process.platform === 'darwin')
		return 'macOS ' + spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout.trim();
	return osVersion();
}

let driversHooked = false;
/** Ends every driver this process started when it ends, a signal included: no job outlives its run. */
export function killDriversOnExit() {
	if (driversHooked) return;
	driversHooked = true;
	onExit(() => {
		const list = listProcessesNow();
		for (const driver of childDrivers(list)) killTree(driver, ownChild, list);
	});
}

let screen: { child: ChildProcess; display: string; forget: () => void } | undefined;

/**
 * The first display number tried: not 99, which Selenium's images give their own Xvfb when they
 * start one, so that a container never takes the host's screen.
 */
export const FIRST_DISPLAY = 50;

/**
 * The virtual screen's size. As with a Windows runner's display (provision.ts), it must hold the
 * usual window and the window of each viewport drawn on the screen, but with LINUX_FRAME allowed
 * for: the screen is the suite's own, so it leaves room for any browser's bars (display.ts).
 */
export const VIRTUAL_SCREEN = linuxScreen();

/**
 * Linux runners have no screen: the browsers, the stills and the films share a virtual one, started
 * once per process. Access control is off so that a browser in a container can draw on it too.
 */
export async function ensureScreen({ width, height } = VIRTUAL_SCREEN): Promise<void> {
	if (process.platform !== 'linux' || process.env.DISPLAY || screen) return;
	let number = FIRST_DISPLAY;
	while (existsSync(`/tmp/.X${number}-lock`)) number++;
	const display = ':' + number;
	const child = spawn(
		'Xvfb',
		[display, '-screen', '0', `${width}x${height}x24`, '-ac', '-nolisten', 'tcp'],
		{
			stdio: 'ignore',
			detached: false
		}
	);
	for (let i = 0; i < 100 && !existsSync(`/tmp/.X11-unix/X${number}`); i++) {
		if (child.exitCode !== null) throw Error(`Xvfb ${display} exited (${child.exitCode})`);
		await delay(100);
	}
	if (!existsSync(`/tmp/.X11-unix/X${number}`)) {
		// Not left behind holding its lock (one whose socket folder is read-only goes on running).
		child.kill();
		throw Error(`Xvfb ${display} did not start: no socket /tmp/.X11-unix/X${number}`);
	}
	screen = { child, display, forget: onExit(() => child.kill()) };
	process.env.DISPLAY = display;
}

/** Whether this process started the virtual screen it uses. */
export function ownsScreen(): boolean {
	return !!screen;
}

export function stopScreen() {
	if (!screen) return;
	screen.forget();
	screen.child.kill();
	if (process.env.DISPLAY === screen.display) delete process.env.DISPLAY;
	screen = undefined;
}

/** A driver this module started, at an address. */
export interface Driver {
	port: number;
	stop(): Promise<void>;
	/** Runs a command beside the browser (in a Selenium image's container). */
	exec?: (command: string[]) => Promise<void>;
}

/**
 * What runs in a Selenium image before it stops: the image's user (seluser) made the profiles'
 * files, which the runner's user must be able to delete afterwards.
 */
function profilesCleanup(): string[] {
	return ['chmod', '-R', 'a+rwX', CONTAINER_PROFILES];
}

const SAFARIDRIVER = '/usr/bin/safaridriver';

/**
 * Ends a Safari left in automation (hung, or from a session before): a new session refuses while one
 * is there, and a dead one's window would stay over the next.
 */
export async function killSafari() {
	if (process.platform !== 'darwin') return;
	const name = 'Safari';
	// 1: no such process. Whatever else goes wrong, the session that follows tells.
	const ask = (program: 'pkill' | 'pgrep', ...args: string[]) => run(program, [...args, '-x', name], { limit: 30_000, accept: [1] }).then(({ code }) => code, () => undefined);
	await ask('pkill');
	for (let i = 0; i < 20 && (await ask('pgrep')) === 0; i++) {
		if (i === 10) await ask('pkill', '-9');
		await delay(250);
	}
}

/**
 * One safaridriver per session, on its own port: the `safaridriver` package keeps one for the whole
 * process and refuses a second while it believes the first is alive. One that does not get ready is ended:
 * a start is tried again, and each would leave another behind. `program`, `ms`: tests start another.
 */
export async function startSafaridriver(
	program = (port: number) => spawn(SAFARIDRIVER, [`--port=${port}`], { stdio: 'ignore' }),
	ms = 30000
): Promise<Driver> {
	const port = await freePort();
	const child = program(port);
	const error = new Promise<never>((_, reject) => child.once('error', reject));
	const forget = onExit(() => child.kill('SIGKILL'));
	const stop = async () => {
		forget();
		if (child.pid === undefined || child.exitCode !== null) return;
		child.kill();
		await exited(child, 5000);
	};
	try {
		await Promise.race([waitReady(`http://127.0.0.1:${port}`, ms, child), error]);
	} catch (failure) {
		await stop();
		throw failure;
	}
	return { port, stop };
}

/** Where a Selenium image's browser finds the host's profile folder. */
export const CONTAINER_PROFILES = '/profiles';

/**
 * Selenium's Edge image for releases no published driver drives (104–119), on Linux runners with
 * docker. It shares the host's network (the test site is on its loopback), the host's profile folder
 * (kept across a relaunch or reopen, as everywhere else), the Edge policies provisioning wrote, and,
 * with a window, the host's virtual screen (the film sees the browser). The pinned images start
 * their own Xvfb and VNC unless `START_XVFB`/`SE_START_XVFB` (and the VNC pair) say otherwise; both
 * spellings are given, and only the host screen's own socket is shared.
 */
export function seleniumArgs(
	image: string,
	port: number,
	{ display, profiles }: { display?: string; profiles: string }
): string[] {
	const args = [
		'run',
		'-d',
		'--rm',
		'--network',
		'host',
		'--shm-size',
		'2g',
		'-e',
		`SE_OPTS=--port ${port}`,
		// The page and an app window started beside it.
		'-e',
		'SE_NODE_MAX_SESSIONS=2',
		'-e',
		'SE_NODE_OVERRIDE_MAX_SESSIONS=true',
		'-e',
		'START_VNC=false',
		'-e',
		'SE_START_VNC=false',
		'-v',
		'/etc/opt/edge/policies:/etc/opt/edge/policies:ro',
		'-v',
		`${profiles}:${CONTAINER_PROFILES}`
	];
	if (display) {
		const number = display.replace(/^:/, '').split('.')[0];
		args.push(
			'-e',
			`DISPLAY=${display}`,
			'-e',
			'START_XVFB=false',
			'-e',
			'SE_START_XVFB=false',
			'-v',
			`/tmp/.X11-unix/X${number}:/tmp/.X11-unix/X${number}`
		);
	}
	args.push(image);
	return args;
}

/** How long docker may take to do something to a container that runs. */
const DOCKER_LIMIT = 60_000;

export async function startSelenium(
	image: string,
	headless: boolean,
	profiles: string
): Promise<Driver> {
	const port = await freePort();
	// The image's user (seluser) writes the profiles.
	chmodSync(profiles, 0o777);
	const display = headless ? undefined : process.env.DISPLAY;
	// The image is there already: provisioning brought it.
	const container = (await run('docker', seleniumArgs(image, port, { display, profiles }), { limit: 300_000 })).stdout.trim();
	const forget = onExit(() => spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' }));
	/** One that is not removed now is as this process ends. */
	const remove = () => run('docker', ['rm', '-f', container], { limit: DOCKER_LIMIT }).then(forget, (error: unknown) => console.warn(messageOf(error)));
	try {
		await waitReady(`http://127.0.0.1:${port}`, 120000);
	} catch (error) {
		const logs = await run('docker', ['logs', '--tail', '40', container], { limit: DOCKER_LIMIT }).then(({ stdout, stderr }) => stdout + stderr, messageOf);
		await remove();
		throw Error(`${messageOf(error)}\n${logs}`);
	}
	return {
		port,
		async stop() {
			await run('docker', ['exec', container, ...profilesCleanup()], { limit: DOCKER_LIMIT }).catch((error: unknown) => console.warn(messageOf(error)));
			await remove();
		},
		async exec(command) {
			await run('docker', ['exec', '-d', '-u', 'seluser', ...(display ? ['-e', `DISPLAY=${display}`] : []), container, ...command], { limit: DOCKER_LIMIT });
		}
	};
}
