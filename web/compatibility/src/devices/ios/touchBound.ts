// A touch on iOS that XCTest never ends: given up after a minute as the device's own failure, so that the
// browser is started again at once instead of the scenario's 15 minutes and a restart held up behind it.
//
// On the xcode-27 image a flick (mobile: dragFromToWithVelocity, bars.ts `fold`) took 164 s, and the next
// one 1235 s, after which the restart took longer than 1200 s and the job's 273 other scenarios were not
// run (ios-27.2-phone-2-part3, CI run 51976516744). Appium's log of both: the snapshot of Safari's
// accessibility tree asked for, then nothing at all from XCTest for minutes; a screenshot in the same
// stretch took 505 s. The same flick passed in 2 s in between.
//
// Whether the simulator stood still, or only the browser or WebDriverAgent, is asked once the touch's time
// is up: the simulator's own screenshot (simctl, through neither of them) given STILL_ASK_MS. No answer:
// the simulator stood still (SimulatorStill), and the scenario, which gave no verdict, runs once more
// after the restart (suite/context.ts `ranAgainFor`). An answer, or an error that says nothing of it: the
// browser or WebDriverAgent hung, and the scenario fails as any other whose browser died. Whatever cannot
// be told is a failure.
import { DeviceDied, DeviceFault, SimulatorStill } from '../device.ts';

/** How long one touch may go without an answer: the slowest seen on 15.5 to 26.5 took 21 s (a flick on a page of hundreds of rows). */
export const TOUCH_LIMIT_MS = 60_000;

/** How long the simulator's own screenshot may take before the simulator is taken to stand still. */
export const STILL_ASK_MS = 20_000;

/** XCUITest's own touches, by the `mobile:` command a script names. */
const TOUCHES = /^mobile: (tap|doubleTap|twoFingerTap|tapWithNumberOfTaps|touchAndHold|dragFromTo\w*|swipe|scroll|pinch|rotateElement)$/;

/** The touch a driver command makes, named for the message; undefined for every other command. */
export function touchOf(command: string | symbol, args: readonly unknown[]): string | undefined {
	if (command === 'elementClick') return 'a tap on an element';
	if (command !== 'execute' || typeof args[0] !== 'string') return undefined;
	return TOUCHES.test(args[0]) ? args[0] : undefined;
}

/** What the simulator's own screenshot said, asked once a touch had no answer. */
export type StillAnswer =
	/** It came, after this many ms: the simulator moves. */
	| { answered: number }
	/** None within STILL_ASK_MS. */
	| { silent: true }
	/** It failed otherwise: nothing told of the simulator. */
	| { unclear: string };

/** Asks the simulator whether it answers at all (the device's simctl screenshot), STILL_ASK_MS at most. */
export type StillAsk = () => Promise<StillAnswer>;

/**
 * The error of a touch that had no answer in `ms`: always DeviceDied (the browser is started again, the
 * touch never counts as made), its cause SimulatorStill only where the simulator's own screenshot gave no
 * answer either, a DeviceFault otherwise.
 */
export function noAnswer(touch: string, ms: number, answer: StillAnswer): DeviceDied {
	const waited = `${touch}: XCTest gave no answer in ${Math.round(ms / 1000)} s`;
	if ('silent' in answer) {
		const fault = new SimulatorStill(
			`${waited}, nor the simulator's own screenshot in ${Math.round(STILL_ASK_MS / 1000)} s: the simulator stood still`,
			Math.round((ms + STILL_ASK_MS) / 1000)
		);
		return new DeviceDied(`${fault.message}; WebDriverAgent is ended and the browser started again`, { cause: fault });
	}
	const said =
		'answered' in answer
			? `the simulator's own screenshot came in ${(answer.answered / 1000).toFixed(1)} s: the browser or WebDriverAgent hung, not the simulator`
			: `whether the simulator stood still could not be told (${answer.unclear}): taken as the browser's`;
	const fault = new DeviceFault(`${waited}; ${said}`);
	return new DeviceDied(`${fault.message}; WebDriverAgent is ended and the browser started again`, { cause: fault });
}

/**
 * The touch's answer, or, once it has had none for `ms`, the error `noAnswer` makes of what `ask` says.
 * The touch's own late answer, or its error once the session is ended, goes nowhere.
 */
export function bounded<T>(touch: string, work: Promise<T>, ask: StillAsk, ms = TOUCH_LIMIT_MS): Promise<T> {
	work.catch(() => {});
	let timer: NodeJS.Timeout | undefined;
	const hung = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			void ask()
				.catch((error: unknown) => ({ unclear: error instanceof Error ? error.message : String(error) }) as StillAnswer)
				.then((answer) => reject(noAnswer(touch, ms, answer)));
		}, ms);
	});
	return Promise.race([work, hung]).finally(() => clearTimeout(timer));
}

/** The driver with each of its touches bounded (`bounded`); every other command as it is. */
export function touchBounded<T extends object>(driver: T, ask: StillAsk, ms = TOUCH_LIMIT_MS): T {
	return new Proxy(driver, {
		get(target, key) {
			const value: unknown = Reflect.get(target, key, target);
			if (typeof value !== 'function' || (key !== 'execute' && key !== 'elementClick')) return value;
			return (...args: unknown[]) => {
				const result = (value as (...a: unknown[]) => unknown).apply(target, args);
				const touch = touchOf(key, args);
				// A press held on purpose (`hold`: up to 60 s) has its own time besides.
				const held = (args[1] as { duration?: unknown } | undefined)?.duration;
				return touch && result instanceof Promise ? bounded(touch, result, ask, ms + (typeof held === 'number' ? held * 1000 : 0)) : result;
			};
		}
	});
}

/**
 * The simulator's own screenshot (`take`, simctl io screenshot) as a StillAnswer: its time when it came,
 * silent when it had none in `ms`, unclear when it failed otherwise.
 */
export async function askStill(take: () => Promise<unknown>, ms = STILL_ASK_MS): Promise<StillAnswer> {
	const begun = Date.now();
	let timer: NodeJS.Timeout | undefined;
	const silent = new Promise<StillAnswer>((done) => (timer = setTimeout(() => done({ silent: true }), ms)));
	const taken = take().then(
		(): StillAnswer => ({ answered: Date.now() - begun }),
		(error: unknown): StillAnswer => ({ unclear: error instanceof Error ? error.message.split('\n')[0] : String(error) })
	);
	return Promise.race([taken, silent]).finally(() => clearTimeout(timer));
}

/**
 * The processes of the WebDriverAgent that drives this simulator: its xcodebuild (and anything else whose
 * command names the simulator's id and WebDriverAgent), from `ps -axo pid=,command=`. Left alone they
 * outlive the Appium server, and the next session's WebDriverAgent waited behind the old one.
 */
export function wdaProcesses(ps: string, udid: string): number[] {
	return ps
		.split('\n')
		.map((line) => /^\s*(\d+)\s+(.*)$/.exec(line))
		.filter((m) => m !== null)
		.filter(([, , command]) => command.includes(udid) && /xcodebuild|WebDriverAgent/.test(command))
		.map(([, pid]) => Number(pid));
}
