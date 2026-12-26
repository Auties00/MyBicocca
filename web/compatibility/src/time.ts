// Waiting with a limit, shared by every layer: a device that hangs must not hold the suite.
import { setTimeout as delay } from 'node:timers/promises';

/** What `within` rejects with when the work took too long. */
export class Timeout extends Error {
	override name = 'Timeout';
}

/**
 * Runs `work` and rejects with a Timeout after `ms`, saying what took too long. The work goes on (nothing
 * here can stop it), and its late rejection is ignored. `work` is called inside the race, so one that
 * throws before returning a promise rejects too.
 */
export function within<T>(work: () => Promise<T>, ms: number, what: string): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const running = Promise.resolve().then(work);
	running.catch(() => {});
	return Promise.race([
		running,
		new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Timeout(`${what} took longer than ${Math.round(ms / 100) / 10} s`)), ms);
		})
	]).finally(() => clearTimeout(timer));
}

/** A child process, as far as waiting for its end needs it. */
export interface Exiting {
	exitCode: number | null;
	signalCode?: NodeJS.Signals | string | null;
	once(event: 'exit', listener: () => void): unknown;
	kill(signal?: NodeJS.Signals): boolean;
}

/**
 * Waits up to `ms` for a child to exit (after the caller asked it to), then kills it. Returns at once
 * for one that has already ended.
 */
export async function exited(child: Exiting, ms: number): Promise<void> {
	const ended = () => child.exitCode !== null || (child.signalCode ?? null) !== null;
	if (ended()) return;
	await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(ms)]);
	if (!ended()) child.kill('SIGKILL');
}
