import { setTimeout as delay } from 'node:timers/promises';
import { auditPage } from './audit.ts';
import { seek } from './page.ts';
import type { Execute } from './device.ts';

/** One thing a student does, as the scenarios write it: see their header for what each `do` means. */
export interface Step {
	do: string;
	css?: string;
	text?: string;
	value?: string;
	path?: string;
	key?: string;
	timeout?: number;
}

/** What the shared steps need of a device or a desktop browser. */
export interface Driver {
	evaluate: Execute;
	/** `what` names the step, for a driver that wants to say what it presses. */
	tap(selector: string, what?: string): Promise<unknown>;
	type(selector: string, text: string): Promise<unknown>;
	key(key: string): Promise<unknown>;
	path(): Promise<string>;
	/** How long a layout may take to settle after a change, in milliseconds. */
	patience?: number;
}

export const TARGET = '[data-ci-target]';

/** Waits for `test` to answer `true`. Anything else it answers is said in the failure. */
export async function until(test: () => unknown, what: string, timeout = 20000) {
	const end = Date.now() + timeout;
	let last: unknown;
	do {
		last = await test();
		if (last === true) return;
		await delay(120);
	} while (Date.now() < end);
	throw Error('Timed out waiting for ' + what + (last ? ', ' + last : ''));
}

const describe = (step: Step) =>
	[step.do, step.css ?? step.path ?? step.key, step.text && '"' + step.text + '"', step.value]
		.filter(Boolean)
		.join(' ');

export async function runSteps(driver: Driver, steps: Step[]) {
	for (const step of steps) {
		const what = describe(step);
		const find = (wanted: 'found' | 'missing') =>
			until(
				async () => {
					const state = await driver.evaluate(seek, { css: step.css!, text: step.text });
					return state === wanted || state;
				},
				what,
				step.timeout
			);
		try {
			if (step.do === 'press' || step.do === 'fill') {
				// A control drawn anew between finding and pressing it (a player becoming ready) takes
				// its mark with it, a banner that slides in late can come over it, and a layout still
				// settling can move it between marking and pressing: find it again, up to twice. Finding scrolls a covered control clear, so what stays covered still fails.
				for (let turn = 1; ; turn++) {
					await find('found');
					try {
						if (step.do === 'press') await driver.tap(TARGET, what);
						else await driver.type(TARGET, step.value!);
						break;
					} catch (error) {
						if (
							turn === 3 ||
							!/Missing \[data-ci-target\]|data-ci-target\]" because element wasn't found|"violation":"Control covered|Target moved before tap/.test(
								(error as Error).message
							)
						)
							throw error;
					}
				}
			} else if (step.do === 'see') await find('found');
			else if (step.do === 'gone') await find('missing');
			else if (step.do === 'key') await driver.key(step.key!);
			else if (step.do === 'at')
				await until(async () => new RegExp(step.path!).test(await driver.path()), what);
			else throw Error('Unknown step ' + step.do);
		} catch (error) {
			throw Error('Step "' + what + '": ' + (error as Error).message, { cause: error });
		}
	}
}

/**
 * Fails with every problem the audit found, not only the first. A layout answers a resize over some
 * frames, many of them on a loaded machine: only what is still wrong after a while is wrong.
 */
export async function audit(driver: Driver, where: string, scope?: string) {
	let problems;
	for (const end = Date.now() + (driver.patience ?? 4000); ; await delay(400)) {
		problems = await driver.evaluate(auditPage, scope);
		if (!problems.length) return;
		if (Date.now() > end) break;
	}
	throw Error(where + ': ' + problems.join(' | '));
}
