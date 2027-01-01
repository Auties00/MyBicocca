// Commands on the Mac. Never synchronous: the same process serves the site, and a blocked event loop
// would leave the browser waiting for a page while the command waits for the browser.
import { setTimeout as delay } from 'node:timers/promises';
import { Simctl } from 'node-simctl';
import { Abandoned, DeviceDied, SimulatorStill } from '../device.ts';
import { CommandFailed, run as runProgram } from '../../core/process.ts';
import { untilSeen } from '../../core/wait.ts';
import { firstLine, messageOf } from '../../errors.ts';

interface RunOptions {
	timeout?: number;
	/** Prints the output as it comes (long builds), besides keeping it. */
	shown?: boolean;
}

/** A command that was ended because it had not answered in its time. */
export class NoAnswer extends Error {
	override name = 'NoAnswer';
	/** How long it was given, in ms. */
	readonly after: number;
	constructor(what: string, after: number, options?: ErrorOptions) {
		super(`${what}: timed out after ${after}ms`, options);
		this.after = after;
	}
}

/** Who runs the Mac's programs: the tests answer in their place. */
export const mac = { run: runProgram };

/** Runs a program and returns its standard output; throws NoAnswer when its time was up, in the words a hung simctl is known by (core/errors.ts). */
export async function run(program: string, args: string[], { timeout = 120_000, shown }: RunOptions = {}): Promise<string> {
	try {
		return (await mac.run(program, args, { limit: timeout, shown })).stdout;
	} catch (error) {
		if (error instanceof CommandFailed && error.timedOut) throw new NoAnswer(`${program} ${args.join(' ')}`, timeout, { cause: error });
		throw error;
	}
}

export const xcrun = (args: string[], options?: RunOptions) => run('xcrun', args, options);

/** Errors a wait or a retry never waits through: the lease was abandoned, or the browser died. */
const final = (error: unknown) => error instanceof Abandoned || error instanceof DeviceDied;

/** Asks again a few times: CoreSimulator refuses connections for a moment after restarts. Never what `stands`. */
export async function retry<T>(times: number, pause: number, work: () => Promise<T>, stands: (error: unknown) => boolean = () => false): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await work();
		} catch (error) {
			if (attempt >= times || final(error) || stands(error)) throw error;
			await delay(pause);
		}
	}
}

/**
 * Waits until the check holds, or throws with what it waited for. A check that did something of its own to
 * bring it about (a press) answers 'pressed': the time counts from there, for what the press itself took is no
 * wait for its result. A check may answer so only a fixed number of times.
 */
export async function until(what: string, timeout: number, check: () => Promise<boolean | 'pressed'>, every = 500) {
	let last: unknown;
	const look = async () => {
		try {
			const seen = await check();
			last = undefined;
			return seen || undefined;
		} catch (error) {
			if (final(error)) throw error;
			last = error;
			return undefined;
		}
	};
	const late = () => Error(`Timed out after ${Math.round(timeout / 1000)} s waiting for ${what}` + (last ? `: ${messageOf(last)}` : ''));
	while ((await untilSeen(look, { limit: timeout, every, late })) === 'pressed') await delay(every);
}

/** How long a command of simctl may take: node-simctl ends it then, and `firstStart` takes that end for no answer. */
const SIMCTL_MS = 120_000;

/** node-simctl for one simulator. */
export function simctl(udid: string | null = null) {
	return new Simctl({ udid, execTimeout: SIMCTL_MS, logErrors: true });
}

/** What node-simctl says of a command it gave up on. Not those that start an app: they wait for the app too. */
const GIVEN_UP = /\bsimctl (?!launch\b|openurl\b)[a-z_]+\b.* timed out after (\d+)ms/;

/** Waits for what gives up by itself after `ms`: one that did gave no answer, one that failed before did. */
export async function answered<T>(what: string, ms: number, ask: () => Promise<T>): Promise<T> {
	const started = Date.now();
	return ask().catch((error: unknown) => {
		throw Date.now() - started < ms ? error : new NoAnswer(`${what} (${messageOf(error)})`, ms);
	});
}

/**
 * Safari's first start after a boot. Refused, which CoreSimulator does for a moment, it is asked for again, ten times in
 * all; without an answer only up to `silent` times (versions.ts `silentStarts`). Each start without one is said, and how
 * long the start took in all.
 */
export async function firstStart(launch: () => Promise<unknown>, silent: number, ms = SIMCTL_MS, pause = 1000): Promise<void> {
	const begun = Date.now();
	let unanswered = 0;
	await retry(10, pause, () =>
		answered("Safari's first start", ms, launch).catch((error: unknown) => {
			if (error instanceof NoAnswer) console.log(`Safari's first start gave no answer in ${ms / 1000} s (${++unanswered} of at most ${silent})`);
			throw error;
		}),
		() => unanswered >= silent
	);
	const took = Math.round((Date.now() - begun) / 1000);
	console.log(`Safari first started in ${took} s${unanswered ? `, after ${unanswered} without an answer` : ''}`);
}

/**
 * What is asked of the Mac and its simulator before the browser is opened. Where a command gives no answer, the
 * machine stood still (iOS 27.0 with a load of 456 on 3 cores, 30 Dec 2026; `xcodebuild -version` for 120 s, CI run
 * 52878852159): the browser had no part in it. A command that answers with an error stays that error.
 */
export async function beforeBrowser<T>(ask: () => Promise<T>): Promise<T> {
	try {
		return await ask();
	} catch (error) {
		const ms = error instanceof NoAnswer ? error.after : Number(GIVEN_UP.exec(messageOf(error))?.[1]);
		if (!ms) throw error;
		throw new SimulatorStill(`The Mac gave no answer before the browser was opened: ${firstLine(error)}`, ms / 1000);
	}
}
