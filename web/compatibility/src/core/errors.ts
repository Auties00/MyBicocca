// The errors the suite throws on purpose, and what a failure's errors say of whose it is.
// A program goes by an error's class, or by its `code` once it is data; its message is for people, and is never read back.

/** Whose failure it is, as far as is known: the app's, the machine's under it, or neither for sure. */
export const SIDES = ['product', 'infrastructure', 'unknown'] as const;
export type Side = (typeof SIDES)[number];

export abstract class SuiteError extends Error {
	/** The same whatever file throws it and whatever it says. */
	abstract readonly code: string;
	/** The class's name, as in a stack. */
	override get name(): string {
		return this.constructor.name;
	}
}

/**
 * Something under the suite failed: a driver, adb, a simulator, a browser. A check about the page never throws one. That
 * alone does not make the failure the machine's (`sideOf`): the device layer also reports what it finds wrong with the
 * page.
 */
export class MachineError extends SuiteError {
	readonly code: string = 'machine';
	/** Whether its being thrown says by itself that the machine failed, with no known sign in its words. */
	readonly certain: boolean = false;
}

/** Errors of other classes that came out of a call into a device: a library's own, passed on as they are. */
const outOfMachines = new WeakSet<Error>();

/**
 * Runs a call into a device, a driver or a tool: whatever it throws is known for the machinery's from then on. A call that
 * runs a check of the caller's own inside it is not for this: the check's failure would be marked too.
 */
export function machineWork<R>(work: () => R): R {
	const marked = (error: unknown): never => {
		if (error instanceof Error) outOfMachines.add(error);
		throw error;
	};
	try {
		const answer = work();
		return answer instanceof Promise ? (answer.catch(marked) as R) : answer;
	} catch (error) {
		return marked(error);
	}
}

/** The arguments, the environment or a file given are wrong: nothing was started. */
export class BadInput extends SuiteError {
	readonly code = 'bad-input';
}

export class TimedOut extends SuiteError {
	readonly code = 'timed-out';
	/** What was seen last before the time was over, as text, where the wait looked at something. */
	readonly last?: string;
	/** `says` in place of the sentence made of `what` and `ms`. */
	constructor(what: string, ms: number, options: ErrorOptions & { says?: string; last?: string } = {}) {
		super(options.says ?? `${what} took longer than ${Math.round(ms / 100) / 10} s`, options);
		this.last = options.last;
	}
}

/** The error and its causes, outermost first. A cause that leads back to an error already given ends it. */
export function* causes(error: unknown): Generator<Error, undefined> {
	const seen = new Set<unknown>();
	for (let one = error; one instanceof Error && !seen.has(one); one = one.cause) {
		seen.add(one);
		yield one;
	}
}

/** The error of this class among the error and its causes, if there is one. */
export function find<E extends Error>(error: unknown, type: abstract new (...args: never[]) => E): E | undefined {
	for (const one of causes(error)) if (one instanceof type) return one;
	return undefined;
}

/** What was thrown, in words: an Error's message, anything else as text. A library may throw a string or an object. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The first line of what was thrown, at most `max` characters. */
export const firstLine = (error: unknown, max = 300): string => messageOf(error).split('\n', 1)[0].slice(0, max);

/** Signs of a machine, a simulator, an emulator or a driver failing, not the app: what hosted runners were seen to say. */
export const MACHINE_SIGNS: readonly RegExp[] = [
	// Runners
	/runner has received a shutdown signal/i,
	/lost communication with the server/i,
	/hosted runner (was )?lost/i,
	/\bENOSPC\b|no space left on device/i,
	// The iOS simulator's GPU stand-in, and the simulator
	/SimMetalHost|MTLSim|paravirtual/i,
	/simctl.*(timed out|took longer than|failed|error)|Unable to boot (the )?(device|simulator)|CoreSimulatorService/i,
	/xcodebuild failed|WebDriverAgent|WDA (did not|failed|is not)/i,
	// adb and the emulator
	/\badb\b[^\n]*(offline|not found|unauthorized|closed|no devices|cannot connect|protocol fault)/i,
	/device (offline|not found)|no devices\/emulators found|device '[^']*' not found/i,
	/emulator[^\n]*(crash|did not boot|offline|killed)/i,
	/instrumentation process (is not running|cannot be initialized)|UiAutomator2 server/i,
	// Drivers and their sessions. Not `session deleted because of page crash`: the page killed its tab.
	/invalid session id|session not created|session is either terminated|no such session/i,
	/chrome not reachable|disconnected: not connected to DevTools|target (window|frame) (already )?closed/i,
	/Remote debugger is not connected|Could not navigate to webview|webviewConnectTimeout/i,
	/Could not proxy command|socket hang up|\bECONNREFUSED\b|\bECONNRESET\b|\bEPIPE\b/i,
	/(chromedriver|geckodriver|safaridriver|appium)[^\n]*(exited|crashed|not running|failed to start|unexpectedly)/i
];

/**
 * Whether the machinery failed in a way the machine is known for: both must hold, where it came from and what it said,
 * but for an error that is certain of it.
 */
export function machineFailed(error: unknown): boolean {
	const chain = [...causes(error)];
	if (chain.some((one) => one instanceof MachineError && one.certain)) return true;
	const said = chain.map((one) => one.message).join('\n');
	return chain.some((one) => one instanceof MachineError || outOfMachines.has(one)) && MACHINE_SIGNS.some((sign) => sign.test(said));
}

/**
 * Whose a scenario's failure is. A browser that died without a known sign is `unknown` (a page can kill a browser), and
 * so are a scenario that ran out of time and one cancelled before its end. Every other failure is the product's: a check
 * found something wrong, also where it says ECONNREFUSED.
 */
export function sideOf(error: unknown, facts: { died?: boolean; timedOut?: boolean; cancelled?: boolean } = {}): Side {
	if (machineFailed(error)) return 'infrastructure';
	return facts.died || facts.timedOut || facts.cancelled ? 'unknown' : 'product';
}
