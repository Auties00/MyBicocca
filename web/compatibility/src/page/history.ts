// The page's own history moves, counted from the bundle's load: a Back or Forward that lands on another
// entry of the same address (an app that routes on its own replaces one entry by another of the same
// address) changes neither the document nor the address, and only its popstate tells it happened. A
// popstate the app caused itself (its own history.back, as a dialog closing by Back does) is counted
// apart: it is not the student's Back.

/** Popstates since the bundle loaded: the app's own (after its history.back, forward or go), and the rest. */
export interface HistoryMoves {
	/** Popstates not preceded by the app's own call: Back or Forward from outside the page. */
	outside: number;
	/** Popstates that followed the app's own history.back, forward or go. */
	own: number;
}

const moves: HistoryMoves = { outside: 0, own: 0 };
/**
 * When the app's own calls were made whose popstate has not come yet. One older than `OWN_MS` is
 * dropped: a call with no entry to go to gives no popstate, and must not take a later Back for its own.
 */
const asked: number[] = [];
const OWN_MS = 1000;

/** Counts as the bundle loads, before the app's scripts (site/inject.ts), so no app call is missed. */
export function listenForHistory() {
	const proto = History.prototype;
	for (const name of ['back', 'forward', 'go'] as const) {
		const original = proto[name] as (this: History, ...args: unknown[]) => void;
		Object.defineProperty(proto, name, {
			configurable: true,
			writable: true,
			value: function (this: History, ...args: unknown[]) {
				// `go(0)` reloads: no popstate comes of it.
				if (!(name === 'go' && !args[0])) asked.push(performance.now());
				return original.apply(this, args);
			}
		});
	}
	addEventListener(
		'popstate',
		() => {
			const now = performance.now();
			while (asked.length && now - asked[0]! > OWN_MS) asked.shift();
			if (asked.length) {
				asked.shift();
				moves.own++;
			} else moves.outside++;
		},
		{ capture: true, passive: true }
	);
}

/** The page's history moves so far (`HistoryMoves`). */
export function historyMoves(): HistoryMoves {
	return { ...moves };
}
