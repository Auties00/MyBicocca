// A command that sets the job's machine up from the network (packages, tools), not waited for without end:
//
//   node src/setup/steadily.ts <command> [arguments]
//
// When nothing new comes for QUIET, or it isn't through after LONGEST, it is ended with all it started and run once
// more; so is one that failed. The second time the job ends with a reason of its own (SetupStopped) that says what the
// command last did: the fault is the machine's or its network's, no verdict on the app, and the next wave runs the
// target again (web-compatibility-group.yml, src/cli/waves.ts). Of 207 Linux jobs of 20 to 30 Dec 2026 four stood 7 to
// 23 minutes in `apt-get`, which takes 20 seconds, without a word of it in their logs.
//
// It runs before `npm ci`, so nothing it imports may need a package.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MachineError } from '../core/errors.ts';

/** How long a command may bring nothing. */
export const QUIET = 3 * 60_000;

/**
 * How long it may take in all: a mirror that answers by drops, or for each of a hundred packages only after its time
 * is up, brings a little all the while. What came is kept by apt and npm, so the second try goes on from there.
 */
export const LONGEST = 5 * 60_000;

/** Those that say nothing while they download: well, brew was silent for 175 s, winget for 95 and sdkmanager for the 101 of an Android image. Only LONGEST holds for them. */
const SILENT = new Set(['brew', 'winget', 'sdkmanager']);

/** How long this command may bring nothing. */
export const quietFor = (command: string) => (SILENT.has(command.split('/').at(-1)!) ? LONGEST : QUIET);

/** The first words of every such end: the reports and the workflow know it by them. */
export const SETUP_STOPPED = "The machine's setup stopped";

/** The setup stopped twice: nothing more is tried on this machine. */
export class SetupStopped extends MachineError {
	override readonly code = 'setup-stopped';
	override readonly certain = true;
	constructor(why: string) {
		super(why.startsWith(SETUP_STOPPED) ? why : `${SETUP_STOPPED}: ${why}`);
	}
}

/** Tells the job's later steps, by a variable of theirs. */
export function tellJob(name: string, words: string) {
	if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `${name}=${words.replace(/\s+/g, ' ')}\n`);
}

/** One of them ends the job by that name (`SETUP_STOPPED_STEP`, config/groups.ts). */
export const markStopped = (error: SetupStopped) => tellJob('MYBICOCCA_SETUP_STOPPED', error.message);

/**
 * The command made to tell its progress, where it can: apt each percent of a download and each package, npm each
 * answer of the registry. apt also waits for a lock another process still holds, in place of failing.
 */
export function talking(words: readonly string[]): string[] {
	const apt = words.indexOf('apt-get');
	if (apt >= 0) return [...words.slice(0, apt + 1), '-o', 'APT::Status-Fd=1', '-o', 'DPkg::Lock::Timeout=60', ...words.slice(apt + 1)];
	if (words[0] === 'npm') return ['npm', '--loglevel=http', ...words.slice(1)];
	return [...words];
}

/** Lines that are only that telling, or a progress bar: not for the log. */
const TOLD = /^(dlstatus|pmstatus|pmconffile):|^npm http |^\[[= ]*\] *\d+%/;

/** What fails and is tried again: apt's `Ign:` and `Err:` (a mirror that does not answer gives one every half minute) and npm's attempts. */
const FAILING = /^(Ign|Err):|^[WE]: |\battempt \d+ failed\b/;

/** What apt, npm and sdkmanager say when the network brought them nothing: no fault of what was asked for. A 404 is the registry's too: every package is asked for as a lockfile has it. */
const UNREACHED = /^E: (Failed|Unable) to fetch|^npm (ERR!|error) (network |code E[45]\d\d\b)|^Failed to (download package archive|connect to remote repository)/;

/** What a line says, without the time left (in brackets) and parts of a percent, or nothing if it says no progress. */
export function progress(line: string): string {
	return FAILING.test(line) ? '' : line.replace(/\([^)]*\)/g, '').replace(/(\d)\.\d+/g, '$1').trim();
}

/** npm's words round a failure that say nothing of it: the line before them does. */
const ROUND = /^npm (ERR!|error) (A complete log of this run|\d+\b|$)/;

export interface SteadyOptions {
	/** Where it runs, if not here. */
	cwd?: string;
	quiet?: number;
	longest?: number;
	/** The wait before a command that failed runs once more. */
	pause?: number;
	log?: (line: string) => void;
}

interface End {
	/** Its exit code, or the signal that ended it. */
	code: number | string;
	/** Why it was ended before its time, or nothing. */
	stopped: string;
	unreached: boolean;
	/** The last it said by itself, whatever it was. */
	last: string;
}

/** The process and all it started, those below first. */
function family(root: number): number[] {
	const rows = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).stdout.trim().split('\n').map((row) => row.trim().split(/\s+/).map(Number));
	const below = (pid: number): number[] => [...rows.filter(([, parent]) => parent === pid).flatMap(([child]) => below(child)), pid];
	return below(root);
}

const runs = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM';
	}
};

/** Ends the process and all it started, root's too (`sudo apt-get`, which keeps its locks while it lives), and waits until they are gone. */
async function end(root: number) {
	if (process.platform === 'win32') return void spawnSync('taskkill', ['/PID', String(root), '/T', '/F'], { stdio: 'ignore' });
	const all = family(root);
	for (const signal of ['TERM', 'KILL'] as const) {
		for (const pid of all)
			try {
				process.kill(pid, `SIG${signal}`);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === 'EPERM') spawnSync('sudo', ['-n', 'kill', '-s', signal, String(pid)], { stdio: 'ignore' });
			}
		for (let i = 0; i < 50 && all.some(runs); i++) await delay(200);
		if (!all.some(runs)) return;
	}
}

function once(words: readonly string[], { quiet, longest, log, cwd }: Required<Omit<SteadyOptions, 'pause' | 'cwd'>> & Pick<SteadyOptions, 'cwd'>): Promise<End> {
	return new Promise((resolve, reject) => {
		const [command, ...args] = talking(words);
		const stdio: ['inherit', 'pipe', 'pipe'] = ['inherit', 'pipe', 'pipe'];
		// npm is a command file on Windows, which only a shell runs.
		const child = process.platform === 'win32' && command === 'npm' ? spawn([command, ...args].join(' '), { stdio, cwd, shell: true }) : spawn(command, args, { stdio, cwd });
		const said = new Set<string>();
		let last = '';
		let stopped = '';
		let unreached = false;
		const finish = (code: number | string) => {
			clearTimeout(still);
			clearTimeout(whole);
			resolve({ code, stopped, unreached, last });
		};
		const stop = async (why: string) => {
			if (stopped) return;
			stopped = why;
			if (child.pid !== undefined) await end(child.pid);
			// Whatever outlived it may hold its output open.
			child.stdout.destroy();
			child.stderr.destroy();
			child.unref();
			finish('ended');
		};
		const still = setTimeout((why: string) => void stop(why), quiet, `brought nothing for ${minutes(quiet)}`);
		const whole = setTimeout((why: string) => void stop(why), longest, `was not through after ${minutes(longest)}`);
		for (const stream of [child.stdout, child.stderr]) {
			let rest = '';
			const line = (text: string) => {
				if (!text.trim()) return;
				// What it says on being ended is not what it stood at.
				if (!stopped && !(last && ROUND.test(text.trim()))) last = text.trim();
				unreached ||= UNREACHED.test(text);
				if (!TOLD.test(text)) log(text);
				const news = progress(text);
				if (!news || said.has(news)) return;
				said.add(news);
				if (!stopped) still.refresh();
			};
			stream.setEncoding('utf8').on('data', (chunk: string) => {
				const lines = (rest + chunk).split(/\r\n|\n|\r/);
				rest = lines.pop()!;
				lines.forEach(line);
			});
			stream.on('end', () => line(rest));
		}
		child.on('error', (error) => {
			clearTimeout(still);
			clearTimeout(whole);
			reject(error);
		});
		child.on('close', (code, signal) => stopped || finish(code ?? signal ?? 'unknown'));
	});
}

const minutes = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} minutes`);

/** Runs the command to its end, once more after a stop or a failure. Throws SetupStopped when it was ended (`quiet`, `longest`) or reached no server, else what the second failure was. */
export async function steadily(command: string, args: readonly string[], { quiet = quietFor(command), longest = LONGEST, pause = 30_000, log = console.log, cwd }: SteadyOptions = {}) {
	const words = [command, ...args];
	const name = words.join(' ').slice(0, 160);
	const why = ({ code, stopped, last }: End) => `${stopped || `ended with ${code}`} (last: ${last.slice(-200) || 'not a word'})`;
	const first = await once(words, { quiet, longest, log, cwd });
	if (first.code === 0) return;
	log(`::warning title=Setup::\`${name}\` ${why(first)}: it runs once more`);
	if (!first.stopped) await delay(pause);
	const apt = words.indexOf('apt-get');
	if (first.stopped && apt >= 0) {
		const also = (...command: string[]) => {
			const [program, ...rest] = [...words.slice(0, apt), ...command];
			spawnSync(program, rest, { stdio: 'ignore', timeout: quiet });
		};
		// Ended among its packages, dpkg takes no other before it has gone through those.
		also('dpkg', '--configure', '-a');
		// GitHub's Ubuntu has a list of mirrors, but apt only leaves the first when it cannot connect to it. One that
		// connects and never answers holds each file for minutes, so the second try goes to the next.
		also('sed', '-i', '/priority:1$/d', '/etc/apt/apt-mirrors.txt');
	}
	const second = await once(words, { quiet, longest, log, cwd });
	if (second.code === 0) return;
	if (first.stopped || second.stopped || second.unreached) throw new SetupStopped(`\`${name}\` ${why(first)}, then once more ${why(second)}`);
	throw Error(`\`${name}\` ${why(second)}, twice`);
}

/** The exit code that says SetupStopped (EX_TEMPFAIL). */
const STOPPED = 75;

/** The same for code that waits for its commands: this file, run as one. */
export function steadilySync(command: string, args: readonly string[]) {
	const done = spawnSync(process.execPath, [fileURLToPath(import.meta.url), command, ...args], { stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' });
	if (done.error) throw done.error;
	const reason = done.stderr.trim();
	if (done.status === STOPPED) throw new SetupStopped(reason);
	if (done.status !== 0) throw Error(reason || `${command} ended with ${done.status ?? done.signal}`);
}

if (import.meta.main) {
	const [command, ...args] = process.argv.slice(2);
	if (!command) {
		console.error('Usage: node src/setup/steadily.ts <command> [arguments]');
		process.exit(2);
	}
	// For its tests, which cannot wait minutes.
	const quiet = Number(process.env.MYBICOCCA_QUIET_MS) || undefined;
	await steadily(command, args, { quiet, ...(quiet && { pause: 0 }) }).catch((error: unknown) => {
		if (error instanceof SetupStopped) markStopped(error);
		console.error((error as Error).message);
		process.exitCode = error instanceof SetupStopped ? STOPPED : 1;
	});
}
