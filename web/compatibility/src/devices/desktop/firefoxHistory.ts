// Back and Forward in a Firefox that lacks an event WebdriverIO waits for. WebdriverIO 10.1 asks for six
// events in one call before it moves: a Firefox that knows one of them not refuses the whole call
// (`browsingContext.historyUpdated`: 128 and 140 lack it, 145 and later have it; 128 lacks
// `navigationCommitted` too), and nothing has moved then. The browser itself is asked, not its version:
// any that takes the call goes WebdriverIO's way.
//
// The other way is as strict. Firefox's own command fails where there is no such entry, and where its
// history did not move. Then the page must have: another document in the window, or the same one told of
// the move (`popstate`).
import { untilSeen } from '../../core/wait.ts';
import { firstLine } from '../../errors.ts';
import { isDead } from './errors.ts';
import { ARRIVED, LEAVING } from './scripts.ts';

/** What of a WebDriver session this needs. */
export interface FirefoxSession {
	back(): Promise<unknown>;
	forward(): Promise<unknown>;
	browsingContextTraverseHistory(to: { context: string; delta: number }): Promise<unknown>;
	executeScript(script: string, args: unknown[]): Promise<unknown>;
}

/** How long the page may take to be there, once the history has moved. */
export const ARRIVAL_WAIT = 30_000;

const refused = (error: unknown) => /is not a valid event name/.test(String(error));

export class FirefoxHistory {
	/** Whether this browser has refused WebdriverIO's events. */
	#refuses = false;

	async go(s: FirefoxSession, way: 'back' | 'forward', context: string, wait = ARRIVAL_WAIT): Promise<void> {
		if (!this.#refuses)
			try {
				await (way === 'back' ? s.back() : s.forward());
				return;
			} catch (error) {
				if (!refused(error)) throw error;
				this.#refuses = true;
			}
		const left = await s.executeScript(LEAVING, []);
		await s.browsingContextTraverseHistory({ context, delta: way === 'back' ? -1 : 1 });
		let last = '';
		await untilSeen(
			async () => {
				try {
					const [doc, state, told] = (await s.executeScript(ARRIVED, [])) as [string, string, boolean];
					if (doc === left ? told : state !== 'loading') return true;
					last = doc === left ? 'the page did not move' : 'the next page is still loading';
				} catch (error) {
					// Between two documents a script has nowhere to run.
					if (isDead(error)) throw error;
					last = firstLine(error);
				}
				return undefined;
			},
			{ limit: wait, every: 50, late: () => Error(`${way === 'back' ? 'Back' : 'Forward'} did not arrive within ${wait} ms: ${last}`) }
		);
	}
}
