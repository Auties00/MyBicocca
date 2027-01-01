// What an iOS device sends, asked first whether the scenario it is for was given up (devices/lease.ts).
import { checkpoint } from '../../core/lease.ts';

/** The object `current()` returns, looked up again on each use (a restart replaces the driver): a scenario given up gets nothing of it. */
export function checked<T extends object>(current: () => T): T {
	return new Proxy({} as T, {
		get(_, key) {
			checkpoint();
			const target = current();
			const value: unknown = Reflect.get(target, key, target);
			if (typeof value !== 'function') return value;
			return (...args: unknown[]) => {
				checkpoint();
				return (value as (...a: unknown[]) => unknown).apply(target, args);
			};
		}
	});
}
