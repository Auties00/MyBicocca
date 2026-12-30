// Several things checked in one scenario, each whatever the others gave, and what each gave said as it
// ends: with how long each took, and which had their turn before the scenario was given up or its browser died.
import type { TestContext } from 'node:test';
import { Unsupported } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { Skip } from './context.ts';
import { Problems } from './problems.ts';
import { fatal } from './steps.ts';

/** What stands in the way of one and of all after it: they are not run, and it names them. */
export class NoneAfter extends Error {}

/** Runs `run` on each, in order, and fails with what failed, each named. */
export async function inTurn<T extends { name: string }>(
	t: Pick<TestContext, 'diagnostic'>,
	all: readonly T[],
	run: (one: T, index: number) => Promise<void>
): Promise<void> {
	const problems = new Problems();
	for (const [index, one] of all.entries()) {
		const from = Date.now();
		const took = () => `${Math.round((Date.now() - from) / 1000)} s`;
		try {
			await run(one, index);
			t.diagnostic(`${one.name}: ${took()}`);
		} catch (error) {
			// What this device cannot carry out (a tab it cannot follow) is the flows area's skip.
			if (error instanceof Skip || error instanceof Unsupported) {
				t.diagnostic(`${one.name} not run: ${messageOf(error)}`);
				continue;
			}
			if (fatal(error)) throw error;
			const none = error instanceof NoneAfter;
			problems.add(none ? messageOf(error) : `${one.name}: ${messageOf(error)}`);
			t.diagnostic(`${one.name}: failed after ${took()}: ${messageOf(error)}`);
			if (none) break;
		}
	}
	problems.judge();
}
