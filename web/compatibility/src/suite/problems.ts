// What several checks of one scenario find, each whatever the others gave, told together at its end.
//
// A check's failure is kept and the scenario goes on. What ends a scenario is no finding and goes through:
// the browser dead, the lease or the scenario given up, a skip (steps.ts `fatal`). Kept as a finding, a dead
// browser made every check after it fail the same way, a skip became a failure, and a simulator that stood
// still was never run again (context.ts `ranAgainFor`).
//
// Nor is anything found lost when something else ends the scenario: context.ts tells what is kept here with it.
import { messageOf } from '../errors.ts';
import { keepFound, type Kept } from './context.ts';
import { fatal } from './steps.ts';

export class Problems implements Kept {
	readonly between: string;
	#found: { said: string; error?: Error }[] = [];

	/** `between` stands between two of them in the scenario's error. */
	constructor(between = ' || ') {
		this.between = between;
		keepFound(this);
	}

	/** Runs a check; whether it passed. `named` puts its failure in the scenario's words. */
	async of(check: () => Promise<unknown>, named = (said: string) => said): Promise<boolean> {
		try {
			await check();
			return true;
		} catch (error) {
			if (fatal(error)) throw error;
			this.#found.push({ said: named(messageOf(error)), error: error instanceof Error ? error : undefined });
			return false;
		}
	}

	/** Whether nothing was found so far. */
	get none(): boolean {
		return !this.#found.length;
	}

	add(...said: string[]) {
		this.#found.push(...said.map((one) => ({ said: one })));
	}

	/** Fails if anything was found. With `alone`, a single check's failure as it was thrown, its cause with it. */
	judge({ alone = false } = {}) {
		if (!this.#found.length) return;
		const [first] = this.#found;
		const thrown = alone && this.#found.length === 1 && first.error ? first.error : Error(this.untold().join(this.between));
		this.#found = [];
		throw thrown;
	}

	/** What nobody has told yet; told now. */
	untold(): string[] {
		const said = this.#found.map((one) => one.said);
		this.#found = [];
		return said;
	}
}
