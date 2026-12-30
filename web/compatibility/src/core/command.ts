// How a command (cli/) runs and ends: what it started is closed whether it finishes, fails or is asked to stop, and
// nothing that hangs keeps the job.
import { stripVTControlCharacters } from 'node:util';
import { messageOf, SuiteError } from './errors.ts';
import { within } from './wait.ts';

/** The job is being stopped: cancelled on GitHub, or Ctrl+C. */
export class Stopped extends SuiteError {
	readonly code = 'stopped';
	readonly signal: 'SIGINT' | 'SIGTERM';
	constructor(signal: 'SIGINT' | 'SIGTERM') {
		super(`Stopped by ${signal}`);
		this.signal = signal;
	}
}

export interface Command {
	/** Ends with a Stopped when the job is being stopped. */
	readonly signal: AbortSignal;
	/** Has this closed at the end, the last opened first, each within its time. One that fails or hangs is said, and the next is closed. */
	closing(what: string, close: () => unknown, ms?: number): void;
}

export interface CommandOptions {
	/** How long the work may go on once it is asked to stop: to write its report. */
	grace?: number;
	/** How long after its end a process that something still holds is given. */
	linger?: number;
}

const say = (text: string) => process.stderr.write(`${text}\n`);

/**
 * Runs a command and ends this process with its exit code: what `work` gives (0 for nothing), 1 for an error, 130 or
 * 143 when it was stopped, whatever `work` made of that. A parent that cannot signal (Windows ends a signalled process
 * at once) sends the message `{ stop: 'SIGTERM' }`.
 *
 * GitHub sends a cancelled step's own process SIGINT (Ctrl+C on Windows), after 7.5 s SIGTERM (Ctrl+Break) and kills it
 * 2.5 s later: the second is no reason to leave the report half written. Only a second Ctrl+C ends the process at once.
 */
export async function command(work: (command: Command) => Promise<number | void>, { grace = 60_000, linger = 5_000 }: CommandOptions = {}): Promise<void> {
	const stop = new AbortController();
	const stopped = Promise.withResolvers<void>();
	const onSignal = (signal: 'SIGINT' | 'SIGTERM') => {
		if (stop.signal.aborted) {
			if (signal === 'SIGINT' && (stop.signal.reason as Stopped).signal === 'SIGINT') process.exit(exitCode(signal));
			return;
		}
		say(`Stopping on ${signal}`);
		stop.abort(new Stopped(signal));
		stopped.resolve();
	};
	process.on('SIGINT', onSignal).on('SIGTERM', onSignal);
	// Not listened for, it ends the process.
	if (process.platform === 'win32') process.on('SIGBREAK', () => onSignal('SIGTERM'));
	process.on('message', (message) => {
		const signal = (message as { stop?: unknown } | null)?.stop;
		if ((signal === 'SIGINT' || signal === 'SIGTERM') && !stop.signal.aborted) onSignal(signal);
	});

	const open: { what: string; close: () => unknown; ms: number }[] = [];
	let code = 0;
	const running = work({ signal: stop.signal, closing: (what, close, ms = 30_000) => void open.push({ what, close, ms }) });
	try {
		// Asked to stop, the work ends by itself: it has the signal. Where it does not, what it opened is closed under it.
		const late = stopped.promise.then(() => within(grace, 'Stopping', () => running));
		late.catch(() => {});
		code = (await Promise.race([running, late])) ?? 0;
	} catch (error) {
		code = 1;
		if (!(error instanceof Stopped)) say(error instanceof Error ? (error.stack ?? messageOf(error)) : messageOf(error));
	}
	for (let last = open.pop(); last; last = open.pop()) {
		const { what, close, ms } = last;
		await within(ms, what, close).catch((error: unknown) => say(`${what}: ${stripVTControlCharacters(messageOf(error))}`));
	}
	const { reason } = stop.signal as { reason: unknown };
	if (reason instanceof Stopped) code = exitCode(reason.signal);
	// What is still printed on a pipe is lost by process.exit: it ends by itself, or says what holds it.
	process.exitCode = code;
	if (process.connected) process.disconnect();
	setTimeout(() => {
		say(`Still open at the end: ${process.getActiveResourcesInfo().join(', ')}`);
		process.exit(code);
	}, linger).unref();
}

const exitCode = (signal: 'SIGINT' | 'SIGTERM') => (signal === 'SIGINT' ? 130 : 143);
