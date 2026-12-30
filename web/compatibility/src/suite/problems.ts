// What several checks of one scenario find, each whatever the others gave, told together at its end.
//
// A check's failure is kept and the scenario goes on. What ends a scenario is no finding and goes through:
// the browser dead, the lease or the scenario given up, a skip (steps.ts `fatal`). Kept as a finding, a dead
// browser made every check after it fail the same way, a skip became a failure, and a simulator that stood
// still was never run again (context.ts `ranAgainFor`).
//
// Nor is anything found lost when something else ends the scenario: context.ts tells what is kept here with it.
import { machineFailed } from '../core/errors.ts';
import type { Finding } from '../contracts/outcome.ts';
import { messageOf } from '../errors.ts';
import { foundIn, keepFound, type Kept } from './context.ts';
import { fatal } from './steps.ts';

export class Problems implements Kept {
	readonly between: string;
	#found: { finding: Finding; error?: Error }[] = [];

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
			this.failed(error, named);
			return false;
		}
	}

	/** Whether nothing was found so far. */
	get none(): boolean {
		return !this.#found.length;
	}

	/** Keeps a check's failure that was caught elsewhere. */
	failed(error: unknown, named = (said: string) => said) {
		this.#found.push({ finding: { says: named(messageOf(error)), ...(machineFailed(error) ? { machine: true } : {}) }, error: error instanceof Error ? error : undefined });
	}

	add(...found: (string | Finding)[]) {
		this.#found.push(...found.map((one) => ({ finding: typeof one === 'string' ? { says: one } : one })));
	}

	/** Fails if anything was found. With `alone`, a single check's failure as it was thrown, its cause with it. */
	judge({ alone = false } = {}) {
		if (!this.#found.length) return;
		const [first] = this.#found;
		const single = alone && this.#found.length === 1 ? first.error : undefined;
		const found = this.untold();
		const thrown = single ?? Error(found.map((one) => one.says).join(this.between));
		foundIn.set(thrown, { findings: found });
		throw thrown;
	}

	/** What nobody has told yet; told now. */
	untold(): Finding[] {
		const found = this.#found.map((one) => one.finding);
		this.#found = [];
		return found;
	}
}
