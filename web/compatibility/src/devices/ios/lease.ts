// A copy of a device for one scenario. Each copy has its own Token; every command a copy sends (to
// the driver, to simctl) checks it first, so after `abandon()` the scenario's code still running in
// the background stops at its next command, wherever it is: in a member, in a helper that member
// called, in a retry loop, in a wait. It can no longer switch the session's context or touch the
// browser the next scenario uses.

/** Thrown by every command of an abandoned lease. */
export class Abandoned extends Error {
	override name = 'Abandoned';
}

export class Token {
	abandoned = false;
	readonly name: string;
	constructor(name = 'device') {
		this.name = name;
	}
	abandon() {
		this.abandoned = true;
	}
	check(what = 'a command') {
		if (this.abandoned) throw new Abandoned(`${what}: the scenario that leased this ${this.name} was abandoned`);
	}
}

/**
 * The object `current()` returns, as one lease sees it: every method checks the token when called,
 * and the object is looked up again on each use (a restart replaces the driver).
 */
export function guarded<T extends object>(current: () => T, token: Token): T {
	return new Proxy({} as T, {
		get(_, key) {
			token.check(String(key));
			const target = current();
			const value: unknown = Reflect.get(target, key, target);
			if (typeof value !== 'function') return value;
			return (...args: unknown[]) => {
				token.check(String(key));
				return (value as (...a: unknown[]) => unknown).apply(target, args);
			};
		}
	});
}
