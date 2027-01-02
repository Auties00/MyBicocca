// Programs the suite runs: never synchronous, since the process that waits for them also serves the test site; never
// without a limit; and ended with this process.
import { execa, ExecaError, type Options } from 'execa';
import { MachineError } from './errors.ts';
import { poll } from './wait.ts';

/** How long a program asked to end may take before it is killed. */
const GRACE = 5_000;

export interface RunOptions {
	/** Milliseconds; a program still running then is ended. */
	limit: number;
	signal?: AbortSignal;
	input?: string;
	cwd?: string;
	env?: Readonly<Record<string, string>>;
	/** Prints what it says as it comes, too: long builds. */
	shown?: boolean | undefined;
	/** Exit codes that are answers and not failures, besides 0. */
	accept?: readonly number[];
}

export interface Ran {
	stdout: string;
	stderr: string;
	code: number;
}

/** A program that could not be started, ended with a code nobody asked for, or ran out of time. */
export class CommandFailed extends MachineError {
	override readonly code = 'command-failed';
	readonly command: string;
	/** Undefined when it never started, or was ended. */
	readonly exitCode: number | undefined;
	readonly timedOut: boolean;
	readonly stderr: string;
	constructor(error: ExecaError, limit: number) {
		const { command, exitCode, timedOut, signal, code } = error;
		const stderr = typeof error.stderr === 'string' ? error.stderr.trim() : '';
		const how = timedOut ? `took longer than ${limit / 1000} s` : exitCode !== undefined ? `ended with ${exitCode}` : signal ? `was ended by ${signal}` : `did not start (${code ?? error.originalMessage})`;
		super(`${command} ${how}${stderr ? `: ${stderr.slice(-2000)}` : ''}`, { cause: error });
		this.command = command;
		this.exitCode = exitCode;
		this.timedOut = timedOut;
		this.stderr = stderr;
	}
}

const common = ({ limit, signal, input, cwd, env, shown }: RunOptions) =>
	({
		timeout: limit,
		forceKillAfterDelay: GRACE,
		windowsHide: true,
		...(signal ? { cancelSignal: signal } : {}),
		...(input === undefined ? { stdin: 'ignore' } : { input }),
		...(cwd === undefined ? {} : { cwd }),
		...(env ? { env } : {}),
		...(shown ? { stdout: ['pipe', 'inherit'], stderr: ['pipe', 'inherit'] } : {})
	}) satisfies Options;

/** Runs a program to its end. Ended through `signal`, it rejects with the signal's reason. */
export async function run(command: string, args: readonly string[], options: RunOptions): Promise<Ran> {
	options.signal?.throwIfAborted();
	try {
		const { stdout, stderr } = await execa(command, args, common(options));
		return { stdout, stderr, code: 0 };
	} catch (error) {
		if (!(error instanceof ExecaError)) throw error;
		if (error.isCanceled) throw options.signal?.reason;
		if (error.exitCode !== undefined && !error.timedOut && options.accept?.includes(error.exitCode))
			return { stdout: String(error.stdout), stderr: String(error.stderr), code: error.exitCode };
		throw new CommandFailed(error, options.limit);
	}
}

export interface ServeOptions extends Omit<RunOptions, 'limit' | 'accept' | 'input'> {
	/** Whether it is ready to be used, given what it has said so far. */
	ready: (said: string) => boolean | Promise<boolean>;
	/** How long it may take until then. */
	limit: number;
}

/** A program that runs until it is disposed of: a driver, a server, a recorder. */
export interface Served extends AsyncDisposable {
	readonly pid: number;
	/** The last it said, on either stream. */
	said(): string;
	/** Resolves when it ends, by itself or not. */
	readonly ended: Promise<void>;
}

const KEPT = 100_000;

/** Starts a program and gives it once it is ready; one that ends or takes too long before that is a failure. */
export async function serve(command: string, args: readonly string[], options: ServeOptions): Promise<Served> {
	options.signal?.throwIfAborted();
	const { cwd, env, limit, signal } = options;
	const child = execa(command, args, {
		all: true,
		buffer: false,
		reject: false,
		stdin: 'ignore',
		windowsHide: true,
		forceKillAfterDelay: GRACE,
		...(cwd === undefined ? {} : { cwd }),
		...(env ? { env } : {})
	});
	let said = '';
	child.all.on('data', (chunk: Buffer) => (said = (said + chunk.toString()).slice(-KEPT)));
	let over = false;
	const ended = child.then(() => void (over = true));
	const end = async () => {
		child.kill();
		await ended;
	};
	try {
		await poll(
			async () => {
				if (over) throw new MachineError(`${command} ended before it was ready: ${said.trim().slice(-2000)}`);
				return (await options.ready(said)) || undefined;
			},
			{ what: `Starting ${command}`, limit, every: 50, ...(signal ? { signal } : {}) }
		);
	} catch (error) {
		await end();
		throw error;
	}
	return { pid: child.pid!, said: () => said, ended, [Symbol.asyncDispose]: end };
}
